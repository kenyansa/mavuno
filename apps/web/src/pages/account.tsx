import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router';
import { api, demoQuery, meQuery } from '../api.ts';
import { Failure, TextButton } from '../parts/form.tsx';
import { Page } from '../parts/page.tsx';

export function Account() {
  const { t } = useTranslation();
  const { data: me, isPending, error } = useQuery(meQuery);
  const { data: demo } = useQuery(demoQuery);
  const signOut = useMutation({
    mutationFn: api.signOut,
    // A fresh start, so that nothing of this person stays in memory for the next one on a shared phone.
    onSuccess: () => window.location.assign('/'),
  });

  if (isPending) return <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;
  if (error) return <div className="mx-auto max-w-xl px-4 py-8"><Failure error={error} /></div>;
  if (!me) return <Navigate to="/sign-in" replace />;

  const roles = (['farmer', 'buyer'] as const).filter((role) => me.roles.includes(role));
  const isStaff = roles.length === 0;
  const facts = [
    { name: t('account.roles'), value: isStaff ? t('account.staffWork') : roles.map((role) => t(`account.${role}`)).join(', ') },
    ...(isStaff ? [] : [{ name: t('account.place'), value: t('account.placeValue', me.place) }]),
    ...(me.businessName ? [{ name: t('account.business'), value: me.businessName }] : []),
  ];
  const decides = me.roles.includes('admin') || me.roles.includes('support');
  const forStaff = [
    ...(decides ? [
          { to: '/admin/disputes', text: t('dispute.list') },
          // Support in the demo may see the disputes of its own story, and nothing else.
          ...(demo?.story?.current === 'support' ? [] : [{ to: '/admin/conduct', text: t('conduct.list') }, { to: '/admin/identity', text: t('identity.list') }]),
        ] : []),
    ...(me.roles.includes('agent') ? [{ to: '/agent/register', text: t('agent.register') }, { to: '/agent/farms', text: t('agent.farms') }] : []),
  ];
  const menu = me.roles.includes('admin')
    ? [
        ...forStaff,
        { to: '/admin/suggestions', text: t('admin.suggestions') },
        { to: '/admin/products', text: t('admin.products') },
        { to: '/admin/money', text: t('money.title') },
        { to: '/admin/agents', text: t('agent.list') },
      ]
    : isStaff
      ? forStaff
      : [
          ...(me.roles.includes('farmer') ? [
                { to: '/bookings', text: t('booking.list') },
                { to: '/nearby', text: t('nearby.list') },
                { to: '/earnings', text: t('earning.list') },
                { to: '/harvests', text: t('harvest.list') },
                { to: '/farms', text: t('farm.list') },
              ] : []),
          ...(me.roles.includes('buyer') ? [{ to: '/orders', text: t('order.list') }, { to: '/requests', text: t('request.list') }] : []),
          { to: '/badge', text: t('badge.title') },
          { to: '/ratings', text: t('rate.mine') },
          { to: '/standing', text: t('standing.title') },
          { to: '/search', text: t('search.title') },
          { to: '/products', text: t('nav.products') },
        ];
  return (
    <Page title={t('account.title', { name: me.name })}>
      {me.standing !== 'active' && (
        <p className="mb-4 rounded-md border-2 border-alert bg-white px-4 py-3 font-semibold">
          {t(`standing.now.${me.standing}`)}{' '}
          <Link to="/standing" className="text-leaf underline underline-offset-4">{t('standing.see')}</Link>
        </p>
      )}
      <p>{t(isStaff ? 'account.staff' : 'account.next')}</p>
      <nav aria-label={t('account.menu')} className="mt-6">
        <ul className="divide-y divide-line/40 border-y border-line/40">
          {menu.map(({ to, text }) => (
            <li key={to}>
              <Link to={to} className="flex min-h-14 items-center justify-between font-semibold text-leaf hover:underline">
                {text} <span aria-hidden>→</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <dl className="my-8 divide-y divide-line/40 border-y border-line/40">
        {facts.map(({ name, value }) => (
          <div key={name} className="py-3 sm:flex">
            <dt className="text-soft sm:w-40">{name}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <TextButton onClick={() => signOut.mutate()}>{t('account.signOut')}</TextButton>
      <Failure error={signOut.error} />
    </Page>
  );
}
