import styles from "./states.module.css";

function Line({ className }: { readonly className?: string }) {
  return <span aria-hidden="true" className={[styles.bone, className].filter(Boolean).join(" ")} />;
}

const range = (count: number) => Array.from({ length: count }, (_, index) => index);

/** `/decks/loading.tsx`: head with actions and the same rows as the list. */
export function DecksPageSkeleton() {
  return (
    <main aria-busy="true" data-testid="decks-loading">
      <p role="status" className={styles.srOnly}>
        Loading decks…
      </p>
      <div className={styles.decksHead}>
        <h1>Decks</h1>
        <div className={styles.headActions} aria-hidden="true">
          <Line className={styles.actionBone} />
          <Line className={styles.actionBone} />
        </div>
      </div>
      <ul className={styles.deckList} aria-hidden="true">
        {range(4).map((index) => (
          <li key={index} className={styles.deckRow}>
            <Line className={styles.deckName} />
            <Line className={styles.deckMeta} />
            <Line className={styles.deckMetaShort} />
            <Line className={styles.deckChip} />
          </li>
        ))}
      </ul>
    </main>
  );
}

/** `/decks/[id]/loading.tsx`: the editor's header, setup, catalog and deck panel. */
export function DeckEditorSkeleton() {
  return (
    <main aria-busy="true" data-testid="deck-editor-loading">
      <p role="status" className={styles.srOnly}>
        Loading deck…
      </p>
      <div className={styles.editor} aria-hidden="true">
        <div className={styles.editorHead}>
          <div className={styles.headTop}>
            <div className={styles.titleBlock}>
              <Line className={styles.backBone} />
              <Line className={styles.titleBone} />
            </div>
            <div className={styles.counts}>
              {range(3).map((index) => (
                <span key={index} className={styles.counter}>
                  <Line className={styles.counterLabel} />
                  <Line className={styles.counterValue} />
                </span>
              ))}
            </div>
            <div className={styles.headActions}>
              {range(3).map((index) => (
                <Line key={index} className={styles.actionBone} />
              ))}
            </div>
          </div>
        </div>
        <div className={styles.setup}>
          {range(3).map((index) => (
            <div key={index} className={styles.field}>
              <Line className={styles.labelBone} />
              <Line className={styles.inputBone} />
            </div>
          ))}
        </div>
        <div className={styles.tabs}>
          <Line className={styles.tabBone} />
          <Line className={styles.tabBone} />
        </div>
        <div className={styles.layout}>
          <div className={styles.catalog}>
            <div className={styles.tools}>
              <div className={styles.field}>
                <Line className={styles.labelBone} />
                <Line className={styles.inputBone} />
              </div>
              <div className={styles.toggleRow}>
                {range(5).map((index) => (
                  <Line key={index} className={styles.toggleBone} />
                ))}
              </div>
              <div className={styles.toggleRow}>
                {range(4).map((index) => (
                  <Line key={index} className={styles.toggleBone} />
                ))}
              </div>
            </div>
            <ul className={styles.catalogGrid}>
              {range(8).map((index) => (
                <li key={index} className={styles.artTile}>
                  <span className={`${styles.bone} ${styles.artBone}`} />
                  <Line className={styles.lineTitle} />
                  <Line className={styles.lineMeta} />
                </li>
              ))}
            </ul>
          </div>
          <div className={styles.panel}>
            <Line className={styles.panelHead} />
            {range(4).map((index) => (
              <Line key={index} className={styles.panelRow} />
            ))}
            {range(3).map((index) => (
              <Line key={index} className={styles.panelGroup} />
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}

/** `/practice/loading.tsx` and Suspense fallback: the focus-mode match table. */
export function PracticeSkeleton() {
  return (
    <main className={styles.practice} aria-busy="true" data-testid="practice-loading">
      <p role="status" className={styles.srOnly}>
        Setting up the table…
      </p>
      <div className={styles.practiceHeader} aria-hidden="true">
        <Line className={styles.practiceBar} />
        <Line className={styles.practiceTitle} />
        <Line className={styles.practiceBar} />
        <Line className={styles.practiceBarShort} />
        <Line className={styles.practiceBarShort} />
      </div>
      <div className={styles.practiceBody} aria-hidden="true">
        <div className={styles.practiceField}>
          <div className={styles.practiceSide}>
            <span className={styles.practiceZone} />
            <span className={styles.practiceZone} />
          </div>
          <div className={styles.practiceBattlefields}>
            <span className={styles.practiceBattlefield} />
            <span className={styles.practiceBattlefield} />
          </div>
          <div className={styles.practiceSide}>
            <span className={styles.practiceZone} />
            <span className={styles.practiceZone} />
          </div>
          <span className={styles.practiceHand} />
        </div>
        <div className={styles.practicePanel}>
          {range(3).map((index) => (
            <Line key={index} className={styles.practicePanelSection} />
          ))}
        </div>
      </div>
    </main>
  );
}

/** `src/app/loading.tsx`: a neutral fallback for routes without their own skeleton. */
export function RootLoading() {
  return (
    <main aria-busy="true" data-testid="root-loading">
      <p role="status" className={styles.srOnly}>
        Loading…
      </p>
      <div className={styles.rootPage} aria-hidden="true">
        <span className={`${styles.bone} ${styles.rootTitle}`} />
        <span className={`${styles.bone} ${styles.rootPanel}`} />
      </div>
    </main>
  );
}

/** `/play/loading.tsx`: the mode hub head and mode cards reserve their box. */
export function PlayPageSkeleton() {
  return (
    <main aria-busy="true" data-testid="play-loading" className={styles.play}>
      <p role="status" className={styles.srOnly}>
        Loading play…
      </p>
      <div aria-hidden="true" className={styles.playInner}>
        <div className={styles.playHead}>
          <div className={styles.playCopy}>
            <Line className={styles.playKicker} />
            <Line className={styles.playTitle} />
            <Line className={styles.playLede} />
          </div>
          <div className={styles.playEquipped}>
            <span className={`${styles.bone} ${styles.playEquippedArt}`} />
            <div className={styles.playEquippedCopy}>
              <Line className={styles.playLabel} />
              <Line className={styles.playDeckName} />
              <Line className={styles.playLabel} />
            </div>
          </div>
        </div>
        {range(4).map((index) => (
          <div key={index} className={styles.playMode}>
            <span className={`${styles.bone} ${styles.playModeIndex}`} />
            <div className={styles.playModeMain}>
              <Line className={styles.playModeTitle} />
              <Line className={styles.playLabel} />
              <Line className={styles.playLede} />
            </div>
            <span className={`${styles.bone} ${styles.playModeCta}`} />
          </div>
        ))}
      </div>
    </main>
  );
}

/** `/online/loading.tsx`: the Match Finder hub reserves its centered column and cards. */
export function OnlineHubSkeleton() {
  return (
    <main aria-busy="true" data-testid="online-hub-loading" className={styles.onlineHub}>
      <p role="status" className={styles.srOnly}>
        Loading online…
      </p>
      <div aria-hidden="true" className={styles.onlineHubInner}>
        <div className={styles.onlineHubHead}>
          <Line className={styles.playKicker} />
          <Line className={styles.playTitle} />
          <Line className={styles.playLede} />
        </div>
        <div className={styles.onlineHubCard}>
          <Line className={styles.playModeTitle} />
          <div className={styles.onlineHubFind}>
            <span className={`${styles.bone} ${styles.onlineHubDeck}`} />
            <div className={styles.onlineHubFindCopy}>
              <Line className={styles.playDeckName} />
              <Line className={styles.playLabel} />
              <span className={`${styles.bone} ${styles.playModeCta}`} />
            </div>
          </div>
        </div>
        <div className={styles.onlineHubGrid}>
          {range(2).map((index) => (
            <div key={index} className={styles.onlineHubCard}>
              <Line className={styles.playModeTitle} />
              <Line className={styles.playLabel} />
              <Line className={styles.playLede} />
              <span className={`${styles.bone} ${styles.playModeCta}`} />
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}

export interface OnlineConnectionSkeletonProps {
  readonly code?: string;
  readonly connectionLabel?: string;
}

function connectionStatusText(
  loading: string,
  code: string | undefined,
  connectionLabel: string | undefined,
): string {
  if (code === undefined) return loading;
  const label = `Joining room ${code}…`;
  return connectionLabel === undefined ? label : `${label} ${connectionLabel}`;
}

/** Online room loading state: same centered column as the lobby, so joining does not shift. */
export function OnlineRoomSkeleton({ code, connectionLabel }: OnlineConnectionSkeletonProps) {
  return (
    <main aria-busy="true" data-testid="online-room-loading" className={styles.onlineRoom}>
      <p role="status" className={styles.srOnly}>
        {connectionStatusText("Loading room…", code, connectionLabel)}
      </p>
      <div aria-hidden="true" className={styles.onlineRoomInner}>
        <div className={styles.onlineRoomHead}>
          <Line className={styles.playKicker} />
          <Line className={styles.playTitle} />
          <Line className={styles.playLabel} />
          <Line className={styles.playLabel} />
          <span className={`${styles.bone} ${styles.playModeCta}`} />
        </div>
        <div className={styles.onlineRoomCard}>
          <Line className={styles.playLabel} />
          {range(2).map((index) => (
            <div key={index} className={styles.onlineRoomSeat}>
              <Line className={styles.playKicker} />
              <Line className={styles.playDeckName} />
              <Line className={styles.playLabel} />
            </div>
          ))}
        </div>
        <div className={styles.onlineRoomCard}>
          <Line className={styles.playLabel} />
          <div className={styles.onlineRoomDeck}>
            <span className={`${styles.bone} ${styles.onlineRoomDeckArt}`} />
            <div className={styles.playEquippedCopy}>
              <Line className={styles.playLabel} />
              <Line className={styles.playDeckName} />
              <Line className={styles.playLabel} />
            </div>
          </div>
          <span className={`${styles.bone} ${styles.playModeCta}`} />
          <Line className={styles.playLabel} />
        </div>
      </div>
    </main>
  );
}

/** Spectator watch loading state: same centered watch column as the watch lobby. */
export function OnlineWatchSkeleton({ code, connectionLabel }: OnlineConnectionSkeletonProps) {
  return (
    <main aria-busy="true" data-testid="online-watch-loading" className={styles.onlineWatch}>
      <p role="status" className={styles.srOnly}>
        {connectionStatusText("Loading watch room…", code, connectionLabel)}
      </p>
      <div aria-hidden="true" className={styles.onlineWatchInner}>
        <Line className={styles.playLabel} />
        <Line className={styles.playKicker} />
        <Line className={styles.playTitle} />
        <Line className={styles.onlineWatchCode} />
        <div className={styles.onlineRoomCard}>
          <Line className={styles.playModeTitle} />
          <Line className={styles.playDeckName} />
          <Line className={styles.playLabel} />
        </div>
      </div>
    </main>
  );
}
