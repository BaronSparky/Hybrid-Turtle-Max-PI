import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { ensureDefaultUser } from '@/lib/default-user';
import { normalizeBatchPricesToGBP } from '@/lib/market-data';
import { accountingTradeSelect, getHoldingAccounting } from '@/lib/holding-accounting-service';
import { apiError } from '@/lib/api-response';
import { getLivePrices } from '@/lib/live-prices';

export const dynamic = 'force-dynamic';

interface DistributionItem {
  name: string;
  value: number;
  color?: string;
}

function buildDistribution(items: Array<{ key: string; value: number }>, maxItems = 6): DistributionItem[] {
  const sorted = [...items].sort((a, b) => b.value - a.value);
  const head = sorted.slice(0, maxItems);
  const tail = sorted.slice(maxItems);
  const result = head.map((item) => ({ name: item.key, value: item.value }));

  if (tail.length > 0) {
    const otherValue = tail.reduce((sum, item) => sum + item.value, 0);
    result.push({ name: 'Other', value: otherValue });
  }

  return result;
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    let userId = searchParams.get('userId');

    if (!userId) {
      userId = await ensureDefaultUser();
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        equity: true,
        t212Cash: true,
        t212Invested: true,
        t212UnrealisedPL: true,
        t212TotalValue: true,
        t212Currency: true,
      },
    });

    const positions = await prisma.position.findMany({
      where: { userId, status: 'OPEN' },
      include: { stock: true, tradeLogs: { select: accountingTradeSelect } },
    });

    const forceRefresh = searchParams.get('refresh') === 'true';
    const tickers = positions.map((p) => p.stock.ticker);

    const { prices: livePrices } = await getLivePrices(tickers, userId, forceRefresh);

    // Build currency map from stock records
    const stockCurrencies: Record<string, string | null> = {};
    for (const p of positions) {
      stockCurrencies[p.stock.ticker] = p.stock.currency;
    }

    // Normalize all prices to GBP for portfolio value calculations
    const gbpPrices = tickers.length > 0
      ? await normalizeBatchPricesToGBP(livePrices, stockCurrencies)
      : {};
    const accountingById = await getHoldingAccounting(positions, gbpPrices, userId);

    const enriched = positions.map((p) => {
      const accounting = accountingById.get(p.id)!;
      const entryPriceGBP = accounting.cashPaidGbp !== null && p.shares > 0 ? accounting.cashPaidGbp / p.shares : null;
      const gainPercent = accounting.unrealisedPnlGbp !== null && accounting.cashPaidGbp
        ? accounting.unrealisedPnlGbp / accounting.cashPaidGbp * 100 : null;

      return {
        id: p.id,
        ticker: p.stock.ticker,
        accountType: p.accountType,
        entryDate: p.entryDate,
        entryPriceNative: accounting.entryPriceNative,
        currentPriceNative: accounting.currentPriceNative ?? livePrices[p.stock.ticker] ?? null,
        priceCurrency: accounting.priceCurrency,
        sleeve: p.stock.sleeve,
        cluster: p.stock.cluster || 'Unassigned',
        sector: p.stock.sector || 'Unassigned',
        protectionLevel: p.protectionLevel,
        currentPrice: accounting.currentPriceGbp,
        entryPrice: entryPriceGBP,
        shares: p.shares,
        gainPercent,
        gainDollars: accounting.unrealisedPnlGbp,
        value: accounting.valueGbp,
        accounting,
      };
    });

    const computedTotalValue = enriched.every((position) => position.value !== null)
      ? enriched.reduce((sum, position) => sum + position.value!, 0) : null;
    const computedPL = enriched.every((position) => position.gainDollars !== null)
      ? enriched.reduce((sum, position) => sum + position.gainDollars!, 0) : null;
    const computedInvested = enriched.every((position) => position.accounting.cashPaidGbp !== null)
      ? enriched.reduce((sum, position) => sum + position.accounting.cashPaidGbp!, 0) : null;
    const computedNetGain = enriched.every((position) => position.accounting.netGainGbp !== null)
      ? enriched.reduce((sum, position) => sum + position.accounting.netGainGbp!, 0) : null;
    const computedExitCosts = enriched.every((position) => position.accounting.estimatedExitCostsGbp !== null)
      ? enriched.reduce((sum, position) => sum + position.accounting.estimatedExitCostsGbp!, 0) : null;
    const equityValue = user?.equity ?? 0;

    // Use T212 account values as source of truth when available (already GBP-converted by T212)
    const totalValue = user?.t212TotalValue ?? computedTotalValue;
    const unrealisedPL = user?.t212UnrealisedPL ?? computedPL;
    const invested = user?.t212Invested ?? computedInvested;
    const availableCash = user?.t212Cash ?? (computedInvested !== null ? Math.max(0, equityValue - computedInvested) : null);

    const sleeveMap = new Map<string, number>();
    const clusterMap = new Map<string, number>();
    const levelMap = new Map<string, number>();

    for (const p of enriched) {
      const sleeveLabel =
        p.sleeve === 'CORE'
          ? 'Core Stocks'
          : p.sleeve === 'ETF'
          ? 'Core ETFs'
          : p.sleeve === 'HEDGE'
          ? 'Hedge'
          : 'High-Risk';
      sleeveMap.set(sleeveLabel, (sleeveMap.get(sleeveLabel) || 0) + (p.value ?? 0));

      // Use sector as fallback when cluster is missing
      const clusterLabel = p.cluster && p.cluster !== 'Unassigned'
        ? p.cluster
        : p.sector && p.sector !== 'Unassigned'
        ? p.sector
        : 'Uncategorised';
      clusterMap.set(clusterLabel, (clusterMap.get(clusterLabel) || 0) + (p.value ?? 0));
      levelMap.set(p.protectionLevel, (levelMap.get(p.protectionLevel) || 0) + 1);
    }

    const sleeveDistribution = buildDistribution(
      Array.from(sleeveMap.entries()).map(([key, value]) => ({ key, value }))
    );

    const clusterDistribution = buildDistribution(
      Array.from(clusterMap.entries()).map(([key, value]) => ({ key, value }))
    );

    const protectionDistribution = buildDistribution(
      Array.from(levelMap.entries()).map(([key, value]) => ({ key, value })),
      4
    );

    return NextResponse.json({
      accountingSummary: {
        cashPaidGbp: computedInvested,
        valueGbp: computedTotalValue,
        unrealisedPnlGbp: computedPL,
        netGainGbp: computedNetGain,
        netGainPercent: computedNetGain !== null && computedInvested ? computedNetGain / computedInvested * 100 : null,
        estimatedExitCostsGbp: computedExitCosts,
        complete: enriched.every((position) => position.accounting.cashPaidGbp !== null && position.accounting.valueGbp !== null),
        allPurchasesRecorded: enriched.every((position) => ['BROKER_FILLS', 'RECORDED_FILLS'].includes(position.accounting.cashPaidSource)),
      },
      kpis: {
        totalValue,
        unrealisedPL,
        invested,
        cash: availableCash,
        equity: equityValue,
        currency: user?.t212Currency ?? 'GBP',
        openPositions: enriched.length,
        accountTotalValue: user?.t212TotalValue ?? null,
      },
      distributions: {
        sleeves: sleeveDistribution,
        clusters: clusterDistribution,
        protectionLevels: protectionDistribution,
      },
      positions: enriched,
      performance: [],
    });
  } catch (error) {
    console.error('Portfolio summary error:', error);
    return apiError(500, 'PORTFOLIO_SUMMARY_FAILED', 'Failed to fetch portfolio summary', (error as Error).message, true);
  }
}
