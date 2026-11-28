/** CLI: run the evaluation and exit non-zero if a release gate fails (for CI). */
import { prisma } from '@/lib/prisma';
import { runEval } from '@/lib/eval';

const id = await runEval();
const run = await prisma.evalRun.findUniqueOrThrow({ where: { id } });
console.log(run.report);
process.exit(run.gatesPassed ? 0 : 1);
