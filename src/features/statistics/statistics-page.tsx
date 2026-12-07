'use client';
import Link from 'next/link';
import { useLayoutEffect, useRef, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { useAccount } from '@/features/account/runtime';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Spinner } from '@/components/ui/spinner';
import { EmptyState } from '@/components/ui/empty-state';
import { GarmentPhoto } from '@/features/wardrobe/garment-photo';
import {
  colors,
  groups,
  getType,
  type ColorId,
  type TypeId,
} from '@/features/onboarding/catalog';
import {
  rankedItems,
  type HistoricalGarment,
  type Statistics,
} from './contract';
import { useStatistics } from './use-statistics';

const number = (n: number) => n.toLocaleString('en');
export function StatisticsPage() {
  const account = useAccount();
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="app-container app-main statistics-page"
    >
      <p className="app-eyebrow">A little more from what you own.</p>
      <h1>Your wear statistics</h1>
      {!account.loaded ? (
        <p role="status">Loading your account…</p>
      ) : !account.userId ? (
        <EmptyState
          title="Your wardrobe has a story."
          action={
            <Button asChild>
              <Link href="/sign-in">Sign in to view statistics</Link>
            </Button>
          }
        >
          <p>
            Sign in to see your own wear history. Visitor selections have no
            saved wear events.
          </p>
        </EmptyState>
      ) : !account.verified ? (
        <EmptyState
          title="Verify your email first."
          action={
            <Button asChild>
              <Link href="/profile">Open your profile</Link>
            </Button>
          }
        >
          <p>Verify your account before viewing personal wear statistics.</p>
        </EmptyState>
      ) : (
        <AccountStatistics key={account.userId} owner={account.userId} />
      )}
    </main>
  );
}
function GarmentPreview({ garment }: { garment: HistoricalGarment }) {
  let validType = false;
  try {
    validType = Boolean(getType(garment.typeId as TypeId));
  } catch {
    /* Unavailable historical catalog types use a labelled fallback. */
  }
  if (!validType || !Object.hasOwn(colors, garment.color))
    return (
      <div
        className="statistics-photo statistics-placeholder"
        role="img"
        aria-label={`Catalog image unavailable for ${garment.name}`}
      >
        <Icon icon={ImageOff} />
        <span>Image unavailable</span>
      </div>
    );
  return (
    <div className="statistics-photo">
      <GarmentPhoto
        key={`${garment.typeId}-${garment.color}`}
        typeId={garment.typeId as TypeId}
        color={garment.color as ColorId}
        compact
        sizes="96px"
      />
    </div>
  );
}
function ItemList({
  title,
  items,
  empty,
}: {
  title: string;
  items: Statistics['items'];
  empty: string;
}) {
  return (
    <section className="statistics-panel">
      <h2>{title}</h2>
      <p className="wardrobe-help">Active wardrobe · up to five items</p>
      {items.length ? (
        <ol className="statistics-items">
          {items.map((item) => (
            <li key={item.id}>
              <span>{item.name}</span>
              <strong>
                {number(item.count)} {item.count === 1 ? 'wear' : 'wears'}
              </strong>
            </li>
          ))}
        </ol>
      ) : (
        <p>{empty}</p>
      )}
    </section>
  );
}
function AccountStatistics({ owner }: { owner: string }) {
  const saved = useStatistics(owner);
  const [showAll, setShowAll] = useState(false);
  const historyList = useRef<HTMLOListElement>(null);
  const appendedStart = useRef<number | null>(null);
  const value = saved.result;
  const busy = saved.status === 'loading';
  useLayoutEffect(() => {
    if (busy || appendedStart.current === null) return;
    if (saved.status === 'ready')
      historyList.current
        ?.querySelectorAll<HTMLElement>('[data-history-heading]')
        [appendedStart.current]?.focus();
    appendedStart.current = null;
  }, [busy, saved.status, value]);
  const never =
    value?.items
      .filter((item) => item.count === 0)
      .sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1,
      ) ?? [];
  async function more() {
    appendedStart.current = value?.events.length ?? 0;
    if (!(await saved.showMore())) appendedStart.current = null;
  }
  return (
    <>
      <div className="statistics-toolbar">
        <p>All time</p>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => void saved.refresh()}
          aria-busy={busy}
        >
          Refresh statistics
        </Button>
      </div>
      {busy && (
        <p role="status" className="statistics-loading">
          <Spinner />{' '}
          {value
            ? 'Refreshing your saved statistics…'
            : 'Loading your saved statistics…'}
        </p>
      )}
      {saved.error && (
        <section role="alert" className="wardrobe-error">
          <p>{saved.error}</p>
          {value && (
            <p>The last loaded view is shown until a successful refresh.</p>
          )}
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              void (saved.moreError ? saved.showMore() : saved.refresh())
            }
          >
            {saved.moreError ? 'Retry more history' : 'Retry statistics'}
          </Button>
        </section>
      )}
      {value && (
        <>
          <div
            className="statistics-summary"
            role="group"
            aria-label="All-time totals"
          >
            <section className="statistics-panel">
              <h2>Outfit wears</h2>
              <p className="statistics-total">
                {number(value.summary.eventCount)}
              </p>
              <p>One per intentional outfit event.</p>
            </section>
            <section className="statistics-panel">
              <h2>Item wears</h2>
              <p className="statistics-total">
                {number(value.summary.itemWearCount)}
              </p>
              <p>Each outfit adds three item wears, or four with a jacket.</p>
            </section>
          </div>
          <p className="wardrobe-help">
            All-time totals include removed garments. Undone wears are excluded.
          </p>
          {value.summary.eventCount === 0 && (
            <EmptyState
              title="Your wear history starts here."
              action={
                <Button asChild>
                  <Link href="/outfits">Suggest outfits</Link>
                </Button>
              }
            >
              <p>
                Choose I wore this on an outfit to record your first wear. Your
                saved clothes are ready when you are.
              </p>
            </EmptyState>
          )}
          <section className="statistics-panel">
            <h2>Item wears by clothing group</h2>
            <p className="wardrobe-help">
              Includes historical wears of removed garments. The table gives the
              same values as the chart.
            </p>
            <div className="statistics-bars" aria-hidden="true">
              {groups.map((group) => (
                <div key={group}>
                  <span>{group}</span>
                  <div className="statistics-bar-track">
                    <span
                      style={{
                        width: `${value.summary.itemWearCount ? (100 * value.summary.groups[group]) / value.summary.itemWearCount : 0}%`,
                      }}
                    />
                  </div>
                  <span>{number(value.summary.groups[group])}</span>
                </div>
              ))}
            </div>
            <table className="statistics-table">
              <caption>All-time item wears by group</caption>
              <thead>
                <tr>
                  <th scope="col">Clothing group</th>
                  <th scope="col">Item wears</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <tr key={group}>
                    <th scope="row">{group}</th>
                    <td>{number(value.summary.groups[group])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <div className="statistics-rankings">
            <ItemList
              title="Most worn"
              items={rankedItems(value.items).slice(0, 5)}
              empty="No active garments. Historical totals are preserved."
            />
            <ItemList
              title="Least worn"
              items={rankedItems(value.items, true).slice(0, 5)}
              empty="No active garments. Historical totals are preserved."
            />
          </div>
          <section className="statistics-panel">
            <h2>Never worn</h2>
            <p className="wardrobe-help">
              Active garments with zero recorded wears. Least worn also includes
              these items.
            </p>
            {never.length ? (
              <>
                <ul className="statistics-items">
                  {(showAll ? never : never.slice(0, 5)).map((item) => (
                    <li key={item.id}>{item.name}</li>
                  ))}
                </ul>
                {never.length > 5 && (
                  <Button
                    variant="outline"
                    aria-expanded={showAll}
                    onClick={() => setShowAll(!showAll)}
                  >
                    {showAll
                      ? 'Show fewer never-worn items'
                      : `Show all ${number(never.length)} never-worn items`}
                  </Button>
                )}
              </>
            ) : (
              <p>
                {value.items.length
                  ? 'Every active garment has a recorded wear.'
                  : 'No active garments.'}
              </p>
            )}
          </section>
          <section className="statistics-panel">
            <h2>Wear history</h2>
            <p className="wardrobe-help">
              Saved labels and local dates from each event. Catalog images are
              representative; private photos are not copied into history.
            </p>
            {!value.events.length ? (
              <p>No saved wear events.</p>
            ) : (
              <ol className="statistics-history" ref={historyList}>
                {value.events.map((event) => (
                  <li key={event.id}>
                    <article>
                      <h3 tabIndex={-1} data-history-heading>
                        <time dateTime={event.localDate}>
                          {event.localDate}
                        </time>{' '}
                        · {event.timezone}
                      </h3>
                      <ul>
                        {event.items.map(({ garment, removed }) => (
                          <li key={garment.id}>
                            <GarmentPreview garment={garment} />
                            <div>
                              <h4>{garment.name}</h4>
                              {removed && (
                                <p className="statistics-removed">
                                  Removed from wardrobe
                                </p>
                              )}
                              <p>
                                {garment.color} · {garment.formality} ·{' '}
                                {garment.pattern}
                              </p>
                              <p>
                                {garment.seasons.join(', ')}
                                {garment.neckline
                                  ? ` · ${garment.neckline}`
                                  : ''}
                                {garment.sleeves ? ` · ${garment.sleeves}` : ''}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </article>
                  </li>
                ))}
              </ol>
            )}
            {value.nextCursor && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void more()}
                aria-busy={busy}
              >
                {saved.moreError ? 'Retry more history' : 'Show more history'}
              </Button>
            )}
          </section>
        </>
      )}
    </>
  );
}
