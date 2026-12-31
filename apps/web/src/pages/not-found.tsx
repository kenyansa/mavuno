import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Page } from '../parts/page.tsx';

export function NotFound() {
  const { t } = useTranslation();
  return (
    <Page title={t('notFound.title')}>
      <Link to="/" className="font-semibold text-leaf underline underline-offset-4">
        {t('notFound.back')}
      </Link>
    </Page>
  );
}
