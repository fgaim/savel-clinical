import { redirect } from 'next/navigation';

/** Evaluation lives in the clinical app (Insights → Evaluation), for clinicians and admins alike. */
export default function AdminEval() {
  redirect('/eval');
}
