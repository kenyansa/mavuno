import type { Contact } from '@mavuno/shared';
import { useTranslation } from 'react-i18next';

const link = 'inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4';

/** Who the other side is, after the deposit. */
export function ContactCard({ contact, title }: { contact: Contact; title: string }) {
  const { t } = useTranslation();
  const { pin, phone } = contact;
  return (
    <div className="mt-3">
      <p>
        {title}: <span className="font-semibold">{contact.name}</span>
        {contact.businessName && ` (${contact.businessName})`}
      </p>
      <p className="flex flex-wrap gap-x-6">
        {phone && (
          <a href={`tel:${phone}`} className={link}>
            {t('order.call', { phone: phone.replace(/^\+254(\d{3})(\d{3})/, '0$1 $2 ') })}
          </a>
        )}
        {pin && (
          <a
            href={`https://www.openstreetmap.org/?mlat=${pin.latitude}&mlon=${pin.longitude}#map=15/${pin.latitude}/${pin.longitude}`}
            target="_blank"
            rel="noreferrer"
            className={link}
          >
            {t('order.farmPlace')}
          </a>
        )}
      </p>
    </div>
  );
}
