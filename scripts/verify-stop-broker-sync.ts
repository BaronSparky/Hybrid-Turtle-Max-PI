/** Read-only broker protection check. Nonzero exit for mismatches or incomplete verification. */
import 'dotenv/config';
import prisma from '../src/lib/prisma';
import { checkStopBrokerSync, stopVerificationMessage } from '../src/lib/stop-broker-sync-check';

async function main() {
  const report = await checkStopBrokerSync(process.env.SANITY_USER_ID || 'default-user');
  console.log(`[${report.status}] ${stopVerificationMessage(report)}`);
  console.log(`Checked: ${report.checked}; verified: ${report.verified}`);
  if (report.status !== 'VERIFIED') process.exitCode = 1;
}

main().catch(error => {
  console.error('[verify-stop-broker-sync] Verification failed:', error instanceof Error ? error.name : 'unknown error');
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
