import { useTranslation } from 'react-i18next';
import english from '../../../../docs/rules.en.md?raw';
import swahili from '../../../../docs/rules.sw.md?raw';
import { Page } from '../parts/page.tsx';

/** The files use only headings, paragraphs and lists, so a whole Markdown library is not needed. */
export function Rules() {
  const { i18n } = useTranslation();
  const [title = '', ...blocks] = (i18n.language === 'sw' ? swahili : english).trim().split('\n\n');
  return (
    <Page title={title.replace('# ', '')}>
      {blocks.map((block) => {
        if (block.startsWith('## ')) {
          return (
            <h2 key={block} className="mt-8 text-xl font-bold">
              {block.slice(3)}
            </h2>
          );
        }
        if (!block.startsWith('- ')) return <p key={block}>{block}</p>;
        return (
          <ul key={block} className="mt-2 space-y-2">
            {block.split('\n').map((line) => {
              const [, number, text = line.slice(2)] = /^- \*\*(\w+)\*\* (.*)$/.exec(line) ?? [];
              return (
                <li key={line} className="flex gap-3">
                  {number ? <strong className="w-8 shrink-0">{number}</strong> : <span aria-hidden>•</span>}
                  <span>{text}</span>
                </li>
              );
            })}
          </ul>
        );
      })}
    </Page>
  );
}
