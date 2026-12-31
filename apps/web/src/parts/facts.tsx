import type { Answers } from '@mavuno/shared';
import { useQuery } from '@tanstack/react-query';
import { productsQuery } from '../api.ts';
import { useDay, useWords } from './names.ts';

/** What something is called, and what it is. */
export type Fact = [title: string, value: string];

export function FactList({ facts }: { facts: Fact[] }) {
  return (
    <dl className="my-6 divide-y divide-line/40 border-y border-line/40">
      {facts.map(([title, value]) => (
        <div key={title} className="py-3">
          <dt className="text-base text-soft">{title}</dt>
          <dd className="font-semibold break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What the farmer answered to the questions of the product. */
export function useAnswers(productId: number, answers: Answers): Fact[] {
  const words = useWords();
  const day = useDay();
  const { data: products } = useQuery(productsQuery);
  const questions = products?.find((one) => one.id === productId)?.questions ?? [];
  return questions.flatMap((question): Fact[] => {
    const answer = answers[question.key];
    if (answer === undefined) return [];
    if (question.type === 'choice') {
      const option = question.options.find((one) => one.value === answer);
      return [[words(question), option ? words(option) : String(answer)]];
    }
    return [[words(question), question.type === 'date' ? day(String(answer)) : String(answer)]];
  });
}
