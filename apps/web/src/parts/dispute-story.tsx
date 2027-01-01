import { formatCents, type Dispute, type DisputedLot } from '@mavuno/shared';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FactList } from './facts.tsx';
import { useClock, useName } from './names.ts';

/** The booking that it is about. */
export function DisputedLotFacts({ lot }: { lot: DisputedLot }) {
  const { t } = useTranslation();
  const name = useName();
  const clock = useClock();
  return (
    <FactList
      facts={[
        [t('problem.booking'), `${lot.reference}: ${lot.quantity.toLocaleString('en-KE')} × ${name(lot.names.unit)}, ${name(lot.names.product)}`],
        [t('problem.price'), t('problem.each', { amount: formatCents(lot.pricePerUnitCents) })],
        [t('problem.held'), t('problem.heldParts', { deposit: formatCents(lot.depositCents), fee: formatCents(lot.feeCents) })],
        [t('order.pickup'), clock(lot.pickupAt)],
      ]}
    />
  );
}

/** What each side said, and what was decided, in the order it happened. */
export function DisputeStory({ dispute, photoUrl }: { dispute: Dispute; photoUrl: (id: string) => string }) {
  const { t } = useTranslation();
  const other = dispute.openedBy === 'buyer' ? 'farmer' : 'buyer';
  return (
    <>
      <Part title={dispute.openedBy ? t(`problem.reportedBy.${dispute.openedBy}`) : t('problem.nobody')}>
        {dispute.openedBy && <p className="font-semibold">{t(`problem.kind.${dispute.kind}`)}</p>}
        {dispute.reason && <p className="break-words whitespace-pre-line">{dispute.reason}</p>}
      </Part>
      {dispute.openedBy && (
        <Part title={t(`problem.answerOf.${other}`)}>
          <p className="break-words whitespace-pre-line">{dispute.answer ?? t('problem.noAnswerYet')}</p>
        </Part>
      )}
      {dispute.photos.length > 0 && (
        <Part title={t('photo.title')}>
          <ul className="grid grid-cols-2 gap-4">
            {dispute.photos.map((photo, index) => (
              <li key={photo.id}>
                <a href={photoUrl(photo.id)} target="_blank" rel="noreferrer">
                  <img src={photoUrl(photo.id)} alt={t('photo.alt', { number: index + 1 })} className="aspect-square w-full rounded-md border border-line object-cover" />
                </a>
                <p className="text-base text-soft">{t(`problem.photoOf.${photo.by}`)}</p>
              </li>
            ))}
          </ul>
        </Part>
      )}
      {dispute.decisions.slice(0, 1).map((one) => (
        <DecisionPart key={one.round} decision={one} title={t('problem.decision')} />
      ))}
      {dispute.appeals.map((one) => (
        <Part key={one.by} title={t(`problem.appealOf.${one.by}`)}>
          <p className="break-words whitespace-pre-line">{one.reason}</p>
        </Part>
      ))}
      {dispute.decisions.slice(1).map((one) => (
        <DecisionPart key={one.round} decision={one} title={t('problem.secondDecision')} />
      ))}
    </>
  );
}

export function DecisionPart({ decision, title }: { decision: Dispute['decisions'][number]; title: string }) {
  const { t } = useTranslation();
  return (
    <Part title={title}>
      <p className="font-semibold">{t(`problem.outcome.${decision.outcome}`)}</p>
      <p>{t('problem.parts', { farmer: formatCents(decision.farmerCents), buyer: formatCents(decision.buyerCents) })}</p>
      <p className="break-words whitespace-pre-line">{decision.reason}</p>
    </Part>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-xl font-bold">{title}</h2>
      {children}
    </section>
  );
}
