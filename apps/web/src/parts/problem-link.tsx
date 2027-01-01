import type { Lot } from '@mavuno/shared';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

/** To report a problem with a booking once the pickup is near, or to see the one that was reported. */
export function ProblemLink({ lot }: { lot: Lot }) {
  const { t } = useTranslation();
  const mayReport = lot.status === 'booked' && new Date(lot.reportFrom) <= new Date();
  if (!lot.hasProblem && !mayReport) return null;
  return (
    <p>
      <Link to={`/problems/${lot.id}`} className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4">
        {lot.hasProblem ? t('problem.see') : t('problem.report')}
      </Link>
    </p>
  );
}
