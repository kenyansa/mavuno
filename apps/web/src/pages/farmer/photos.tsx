import { MAX_PHOTOS, type MyListing } from '@mavuno/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, listingsQuery } from '../../api.ts';
import { Failure, TextButton } from '../../parts/form.tsx';
import { shrinkPhoto } from '../../parts/shrink-photo.ts';

/** The photos of a farmer's own listing, which can change while it is open. */
export function Photos({ listing, canChange }: { listing: MyListing; canChange: boolean }) {
  const { t } = useTranslation();
  const queries = useQueryClient();
  const refresh = () => queries.invalidateQueries({ queryKey: listingsQuery.queryKey });
  const free = MAX_PHOTOS - listing.photoIds.length;
  const add = useMutation({
    // One at a time, which suits a slow connection. Those that arrived stay, even if a later one fails.
    mutationFn: async (files: File[]) => {
      for (const file of files) await api.addPhoto(listing.id, await shrinkPhoto(file));
    },
    onSettled: refresh,
  });
  const remove = useMutation({ mutationFn: (id: string) => api.removePhoto(listing.id, id), onSettled: refresh });
  if (!canChange && listing.photoIds.length === 0) return null;

  return (
    <section aria-labelledby="photos" className="my-8">
      <h2 id="photos" className="text-xl font-bold">
        {t('photo.title')}
      </h2>
      {canChange && <p className="text-base text-soft">{t('photo.hint', { max: MAX_PHOTOS })}</p>}
      {listing.photoIds.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 gap-4">
          {listing.photoIds.map((id, index) => (
            <li key={id}>
              <img
                src={`/api/me/listings/${listing.id}/photos/${id}`}
                alt={t('photo.alt', { number: index + 1 })}
                className="aspect-square w-full rounded-md border border-line object-cover"
              />
              {canChange && (
                <TextButton onClick={() => remove.mutate(id)} aria-label={t('photo.removeOne', { number: index + 1 })}>
                  {t('photo.remove')}
                </TextButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {canChange && free > 0 && (
        <label className="mt-4 flex min-h-12 cursor-pointer items-center justify-center rounded-md border-2 border-leaf bg-white px-5 font-bold text-leaf focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-ink hover:bg-paper">
          {add.isPending ? t('photo.sending') : t('photo.add')}
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={add.isPending}
            className="sr-only"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])].slice(0, free);
              // So that the same photo can be picked again after a failure.
              event.target.value = '';
              if (files.length) add.mutate(files);
            }}
          />
        </label>
      )}
      <p role="status" className="sr-only">
        {add.isSuccess && t('photo.added')}
      </p>
      <Failure error={add.error ?? remove.error} />
    </section>
  );
}
