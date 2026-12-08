'use client'

/**
 * CHIKICHA — main menu with rules reference, settings, statistics, about.
 */

import { useState } from 'react'
import { useProfile, winRate, averagePlacement, Settings as SettingsT } from '@/lib/store/profile'
import { AvatarView, AVATAR_CHOICES } from './AvatarView'
import { CardView, CardBack, DeckStyleProvider } from './CardView'
import { DECK_STYLES, DECK_STYLE_IDS, DeckStyleId } from '@/lib/game/deckStyles'
import { TABLE_THEMES, TABLE_THEME_IDS, themeVignette, tableTheme } from '@/lib/game/tableThemes'
import { ConfirmDialog } from './ConfirmDialog'
import { InstallAppButton } from './PwaBits'
import { cn } from '@/lib/utils'
import { AiDifficulty } from '@/lib/game/types'

export type MenuView = 'main' | 'ai-setup' | 'lan' | 'online' | 'rules' | 'stats' | 'settings' | 'about'

interface MenuScreenProps {
  onNavigate: (view: MenuView) => void
  onStartAi: (difficulty: AiDifficulty, playerCount: 2 | 3 | 4) => void
}

function MenuItem({
  label, sub, onClick, primary, disabled,
}: {
  label: string
  sub?: string
  onClick: () => void
  primary?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'w-full rounded-2xl px-5 py-4 text-left border transition-all active:scale-[0.98]',
        primary
          ? 'bg-amber-500 border-amber-300 text-emerald-950 shadow-[0_4px_20px_rgba(251,191,36,0.25)]'
          : 'bg-black/30 border-white/10 text-emerald-50 hover:bg-black/40',
        disabled && 'opacity-40 pointer-events-none',
      )}
    >
      <div className="font-bold text-base">{label}</div>
      {sub && <div className={cn('text-xs mt-0.5', primary ? 'text-emerald-950/70' : 'text-emerald-200/60')}>{sub}</div>}
    </button>
  )
}

function SubScreen({ title, onBack, children }: { title: string; onBack: () => void; children: React.ReactNode }) {
  return (
    <div className="w-full max-w-2xl mx-auto px-4 py-4 flex flex-col min-h-full">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-amber-400 font-bold tracking-wide text-lg">{title}</h2>
        <button
          type="button"
          onClick={onBack}
          className="text-sm px-4 h-10 rounded-xl bg-black/30 border border-white/10 text-emerald-100"
        >
          Back
        </button>
      </div>
      <div className="flex-1 min-h-0">{children}</div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Rules reference
// ---------------------------------------------------------------------------

function RulesReference() {
  const sections: Array<{ id: string; title: string; content: React.ReactNode }> = [
    {
      id: 'objective', title: '1. Objective',
      content: <p>Be the first player to empty your hand. When someone runs out, everyone keeps playing for the remaining places — 2nd, 3rd, and the last player holding cards loses.</p>,
    },
    {
      id: 'deck', title: '2. Deck & distribution',
      content: (
        <div className="space-y-2">
          <p>Standard 52-card deck, no jokers. Ranks run 3 4 5 6 7 8 9 10 J Q K A 2, with 2 as the highest card. Suits are cosmetic — they carry no rank and never break ties: a 6 is never stronger than another 6, whatever its suit.</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>4 players — full deck, 13 cards each.</li>
            <li>3 players — 3♣ removed, 17 cards each.</li>
            <li>2 players — 3♣ removed and, because a 51-card deck cannot split into two equal hands, 3♥ is also removed; 25 cards each.</li>
          </ul>
          <p>First game: whoever holds the 3♦ must open with it. Every later game is opened by the previous winner, who may lead anything.</p>
        </div>
      ),
    },
    {
      id: 'combinations', title: '3. Valid combinations',
      content: (
        <div className="space-y-2">
          <ul className="list-disc pl-5 space-y-1">
            <li><b>Single</b> — one card.</li>
            <li><b>Pair</b> — two cards of the same rank. A pair of 2s is just a pair.</li>
            <li><b>Three of a Kind</b> — three of the same rank. Three 2s are ordinary.</li>
            <li><b>Straight</b> — exactly five consecutive ranks: 3-4-5-6-7 up to 10-J-Q-K-A, plus the special A-2-3-4-5, which is the weakest straight. K-A-2-3-4 and J-Q-K-A-2 are invalid.</li>
            <li><b>Full House</b> — a triple plus a different pair.</li>
            <li><b>Four of a Kind — Special</b> — four of the same rank. The 2s are included: four 2s is simply the strongest Special there is.</li>
            <li><b>Straight Doubles</b> — three or more consecutive pairs (3-3-4-4-5-5, …, up to Q-Q-K-K-A-A; the ace-low wrap A-A-2-2-3-3…-5-5 is also legal and weakest). No gaps.</li>
          </ul>
          <p>Flushes are not a combination in Chikicha. No other poker hands count.</p>
        </div>
      ),
    },
    {
      id: 'comparison', title: '4. Beating a play',
      content: (
        <div className="space-y-2">
          <p>A normal play can only be beaten by a <b>stronger combination of the same kind and size</b>: singles by higher singles, pairs by higher pairs, straights by higher straights, and so on. Comparison is <b>rank-only</b> — suits have no rank, so a 6 can never beat another 6 and equal ranks simply cannot beat each other.</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>Single — strictly higher rank (6 does not beat 6, from any suit).</li>
            <li>Pair — strictly higher pair rank.</li>
            <li>Straight — strictly higher top card of the run.</li>
            <li>Full House — the triple rank first, then the pair rank.</li>
            <li>Straight Doubles — the top pair rank.</li>
          </ul>
          <p>You can never beat a pair with a straight or any other cross-kind play. The only exceptions are the instant wins below.</p>
        </div>
      ),
    },
    {
      id: 'baklay', title: '5. Baklay (the bridge)',
      content: (
        <div className="space-y-2">
          <p>Baklay is the bridge: when someone plays a combination, the next player must <b>answer with the same kind, strictly higher</b> — a straight is bridged by a higher straight, a pair by a higher pair. The play chains from player to player, each link stronger than the last.</p>
          <p>Baklay is also the waiting game: throw an <b>unwanted or strategic card</b> to hold the table while you wait out your enemies, and when you truly have no combination to play, you either throw a low card or <b>pass</b> the round and keep your power for a better moment.</p>
          <p>Playing a lone single over a combination is <b>not valid</b>: a single can only answer another single.</p>
        </div>
      ),
    },
    {
      id: 'instantwins', title: '6. Instant wins — the 2 & Four of a Kind',
      content: (
        <div className="space-y-2">
          <p>Two plays win the round <b>on the spot</b>, no matter what is on the table — nobody gets to answer them:</p>
          <ul className="list-disc pl-5 space-y-1">
            <li><b>A lone 2</b> — the highest single, played any time, instantly wins the round.</li>
            <li><b>Four of a Kind — Special</b> — four of the same rank, 2s included.</li>
          </ul>
          <p>The instant winner immediately leads the next round with <b>any combination they choose</b> — that does not have to be another 2, but it can be, and leading it wins yet another round. Holding or spending them is pure strategy; pairs and triples of 2s stay ordinary combinations.</p>
        </div>
      ),
    },
    {
      id: 'passing', title: '7. Passing & re-entry',
      content: (
        <div className="space-y-2">
          <p>Passing is <b>temporary</b>. If the play moves on (someone bridges over it), you are back in — you may play again the moment it is your turn. A successful play resets the pass count.</p>
          <p>A round ends when every other active player has passed since the last successful play — or instantly, when someone plays a lone 2 or a Four-of-a-kind Special. The last player who played wins the round, clears the table, and leads the next one with any valid combination.</p>
          <p>Never are you forced to play your strongest cards — hold your 2s and Specials as long as you dare.</p>
        </div>
      ),
    },
    {
      id: 'winning', title: '8. Winning & placements',
      content: (
        <p>Empty your hand first to take 1st. Finished players stop taking turns and never have to respond to plays. Play continues for 2nd and 3rd; the last player with cards is the loser. The next game is opened by the previous 1st place.</p>
      ),
    },
  ]

  return (
    <div className="space-y-3 pb-6">
      {sections.map((s) => (
        <details key={s.id} className="rounded-xl bg-black/30 border border-white/10 overflow-hidden">
          <summary className="px-4 py-3 font-semibold text-emerald-50 cursor-pointer list-none flex justify-between items-center">
            {s.title}
            <span className="text-emerald-200/50 text-xs">tap</span>
          </summary>
          <div className="px-4 pb-4 pt-1 text-sm text-emerald-100/85 leading-relaxed space-y-2">{s.content}</div>
        </details>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/** Mini card-face preview rendered with a specific deck style. */
function DeckPreview({ id, label, active, onPick }: { id: DeckStyleId; label: string; active: boolean; onPick: () => void }) {
  const style = id === 'random' ? DECK_STYLES.classic : DECK_STYLES[id]
  // Note: CardView renders a <button>, so this wrapper must not be one.
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onPick}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onPick() }}
      aria-pressed={active}
      className={cn(
        'flex flex-col items-center gap-1.5 rounded-xl px-1 py-2 border transition-colors overflow-hidden cursor-pointer',
        active ? 'border-amber-400 bg-amber-500/10' : 'border-white/10 bg-black/30',
      )}
    >
      <DeckStyleProvider style={style}>
        <div className="h-[46px] flex items-end justify-center" aria-hidden>
          <div className="origin-bottom-left" style={{ transform: 'scale(0.58)' }}>
            <div className="flex items-end gap-0.5">
              <CardBack size="sm" />
              <CardView card={{ id: '14S', rank: 14, suit: 'S' }} size="sm" />
            </div>
          </div>
        </div>
      </DeckStyleProvider>
      <span className={cn('text-[10px] font-semibold leading-none', active ? 'text-amber-300' : 'text-emerald-200/70')}>{label}</span>
    </div>
  )
}

function SettingsPanel() {
  const profile = useProfile()
  const set = (patch: Partial<SettingsT>) => profile.updateSettings(patch)

  return (
    <div className="space-y-5 pb-6">
      <div className="rounded-xl bg-black/30 border border-white/10 p-4 space-y-3">
        <h3 className="text-emerald-100 font-semibold text-sm">Profile</h3>
        <div>
          <label className="text-xs text-emerald-200/70 block mb-1" htmlFor="nickname">Nickname</label>
          <input
            id="nickname"
            value={profile.nickname}
            onChange={(e) => profile.setName(e.target.value.slice(0, 20))}
            placeholder="Your name"
            maxLength={20}
            className="w-full h-11 rounded-xl bg-black/40 border border-white/15 px-3 text-emerald-50 placeholder:text-emerald-200/30 outline-none focus:border-amber-400/60"
          />
        </div>
        <div>
          <span className="text-xs text-emerald-200/70 block mb-1">Avatar</span>
          <div className="flex flex-wrap gap-2">
            {AVATAR_CHOICES.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => profile.setAvatar(a)}
                aria-label={`Choose avatar ${a}`}
                aria-pressed={profile.avatar === a}
                className={cn(
                  'rounded-xl border p-0.5 transition-colors',
                  profile.avatar === a ? 'border-amber-400 bg-amber-500/15' : 'border-white/10 bg-black/40',
                )}
              >
                <AvatarView token={a} name={profile.nickname} size="md" />
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-xl bg-black/30 border border-white/10 p-4 space-y-3">
        <h3 className="text-emerald-100 font-semibold text-sm">Table look</h3>
        <div>
          <span className="text-xs text-emerald-200/70 block mb-1.5">Felt theme</span>
          <div className="grid grid-cols-4 gap-1.5">
            {TABLE_THEME_IDS.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => set({ tableTheme: id })}
                aria-pressed={profile.settings.tableTheme === id}
                className={cn(
                  'rounded-lg border p-1.5 flex flex-col items-center gap-1 transition-colors',
                  profile.settings.tableTheme === id ? 'border-amber-400 bg-amber-500/10' : 'border-white/10 bg-black/30',
                )}
              >
                <span
                  className="w-full h-7 rounded-md border border-white/20"
                  style={{ background: themeVignette(TABLE_THEMES[id], 1) }}
                  aria-hidden
                />
                <span className={cn('text-[9px] font-semibold leading-tight', profile.settings.tableTheme === id ? 'text-amber-300' : 'text-emerald-200/70')}>
                  {TABLE_THEMES[id].label}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="text-xs text-emerald-200/70 block mb-1.5">Card design</span>
          <div className="grid grid-cols-5 gap-1.5">
            {([...DECK_STYLE_IDS, 'random'] as DeckStyleId[]).map((id) => (
              <DeckPreview
                key={id}
                id={id}
                label={id === 'random' ? 'Random' : DECK_STYLES[id].label}
                active={profile.settings.deckStyle === id}
                onPick={() => set({ deckStyle: id })}
              />
            ))}
          </div>
          <p className="text-[10px] text-emerald-200/50 mt-1">Random deals a different design every game.</p>
        </div>
      </div>

      <div className="rounded-xl bg-black/30 border border-white/10 p-4 space-y-3">
        <h3 className="text-emerald-100 font-semibold text-sm">Game experience</h3>
        <Toggle label="Sound effects" value={profile.settings.sound} onChange={(v) => set({ sound: v })} />
        <Toggle label="Haptic feedback" value={profile.settings.haptics} onChange={(v) => set({ haptics: v })} />
        <Toggle label="Reduced motion" value={profile.settings.reducedMotion} onChange={(v) => set({ reducedMotion: v })} />
        <div>
          <span className="text-xs text-emerald-200/70 block mb-1">Animation speed</span>
          <div className="grid grid-cols-4 gap-1.5">
            {(['slow', 'normal', 'fast', 'instant'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => set({ animationSpeed: s })}
                className={cn(
                  'h-10 rounded-lg text-xs font-semibold capitalize border',
                  profile.settings.animationSpeed === s
                    ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                    : 'border-white/10 bg-black/40 text-emerald-200/70',
                )}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="text-xs text-emerald-200/70 block mb-1">Card sorting</span>
          <div className="grid grid-cols-3 gap-1.5">
            {([['rank_desc', 'Strong first'], ['rank_asc', 'Weak first'], ['suit', 'By suit']] as const).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => set({ sortMode: mode })}
                className={cn(
                  'h-10 rounded-lg text-xs font-semibold border',
                  profile.settings.sortMode === mode
                    ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                    : 'border-white/10 bg-black/40 text-emerald-200/70',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      className="w-full flex items-center justify-between py-1"
      role="switch"
      aria-checked={value}
    >
      <span className="text-sm text-emerald-100">{label}</span>
      <span className={cn('w-11 h-6 rounded-full border relative transition-colors', value ? 'bg-amber-500 border-amber-300' : 'bg-black/40 border-white/15')}>
        <span className={cn('absolute top-0.5 w-4.5 h-4.5 w-[18px] h-[18px] rounded-full bg-white transition-all', value ? 'left-[22px]' : 'left-0.5')} />
      </span>
    </button>
  )
}

// ---------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------

function StatsPanel() {
  const stats = useProfile((s) => s.stats)
  const reset = useProfile((s) => s.resetStats)
  const rows: Array<[string, string | number]> = [
    ['Games played', stats.gamesPlayed],
    ['First places', stats.firstPlaces],
    ['Second places', stats.secondPlaces],
    ['Third places', stats.thirdPlaces],
    ['Last places', stats.lastPlaces],
    ['Win rate', `${winRate(stats)}%`],
    ['Average placement', averagePlacement(stats) || '—'],
    ['Rounds won', stats.totalRoundsWon],
    ['Brilliants played', stats.brilliantsUsed],
    ['Specials used', stats.specialsUsed],
    ['Games vs AI', stats.aiGames],
    ['Games online', stats.onlineGames],
  ]
  return (
    <div className="space-y-3 pb-6">
      <div className="rounded-xl bg-black/30 border border-white/10 divide-y divide-white/5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between px-4 py-2.5">
            <span className="text-sm text-emerald-200/75">{label}</span>
            <span className="text-sm font-bold text-emerald-50">{value}</span>
          </div>
        ))}
      </div>
      <ConfirmDialog
        title="Reset all statistics?"
        description="Games, placements, Brilliants and Specials are wiped. This cannot be undone."
        confirmLabel="Reset"
        cancelLabel="Keep"
        danger
        onConfirm={reset}
        trigger={
          <button
            type="button"
            className="w-full h-11 rounded-xl bg-black/30 border border-red-500/30 text-red-300 font-semibold text-sm"
          >
            Reset statistics
          </button>
        }
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// AI setup
// ---------------------------------------------------------------------------

function AiSetup({ onStart }: { onStart: (difficulty: AiDifficulty, count: 2 | 3 | 4) => void }) {
  const [difficulty, setDifficulty] = useState<AiDifficulty>('normal')
  const [count, setCount] = useState<2 | 3 | 4>(3)
  const difficulties: Array<{ id: AiDifficulty; label: string; desc: string }> = [
    { id: 'easy', label: 'Easy', desc: 'plays freely, wastes power' },
    { id: 'normal', label: 'Normal', desc: 'keeps combos, paces its 2s' },
    { id: 'hard', label: 'Hard', desc: 'plans hands, hoards Specials' },
  ]
  return (
    <div className="space-y-4 pb-6">
      <div className="rounded-xl bg-black/30 border border-white/10 p-4 space-y-2">
        <h3 className="text-emerald-100 font-semibold text-sm">AI difficulty</h3>
        {difficulties.map((d) => (
          <button
            key={d.id}
            type="button"
            onClick={() => setDifficulty(d.id)}
            className={cn(
              'w-full flex items-center justify-between rounded-lg px-3 py-2.5 border text-left',
              difficulty === d.id ? 'border-amber-400 bg-amber-500/15' : 'border-white/10 bg-black/40',
            )}
          >
            <span>
              <span className={cn('font-semibold text-sm block', difficulty === d.id ? 'text-amber-300' : 'text-emerald-100')}>{d.label}</span>
              <span className="text-[11px] text-emerald-200/60">{d.desc}</span>
            </span>
            {difficulty === d.id && <span className="text-amber-400">✓</span>}
          </button>
        ))}
      </div>
      <div className="rounded-xl bg-black/30 border border-white/10 p-4">
        <h3 className="text-emerald-100 font-semibold text-sm mb-2">Players</h3>
        <div className="grid grid-cols-3 gap-2">
          {([2, 3, 4] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCount(c)}
              className={cn(
                'h-11 rounded-lg font-bold border',
                count === c ? 'border-amber-400 bg-amber-500/15 text-amber-300' : 'border-white/10 bg-black/40 text-emerald-200/70',
              )}
            >
              {c}P
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        onClick={() => onStart(difficulty, count)}
        className="w-full h-12 rounded-xl bg-amber-500 text-emerald-950 font-bold shadow-lg active:bg-amber-400"
      >
        Deal me in
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------

export function MenuScreen({ onNavigate, onStartAi }: MenuScreenProps) {
  const [view, setView] = useState<MenuView>('main')
  const nickname = useProfile((s) => s.nickname)
  const theme = tableTheme(useProfile((s) => s.settings.tableTheme))

  if (view !== 'main') {
    return (
      <div className="fixed inset-0 overflow-y-auto" style={{ background: theme.base }}>
        <div className="pointer-events-none fixed inset-0 opacity-40" style={{ background: themeVignette(theme, 1) }} />
        <div className="relative z-10 min-h-full">
          {view === 'rules' && <SubScreen title="HOW TO PLAY" onBack={() => setView('main')}><RulesReference /></SubScreen>}
          {view === 'stats' && <SubScreen title="STATISTICS" onBack={() => setView('main')}><StatsPanel /></SubScreen>}
          {view === 'settings' && <SubScreen title="SETTINGS" onBack={() => setView('main')}><SettingsPanel /></SubScreen>}
          {view === 'ai-setup' && <SubScreen title="PLAY VS AI" onBack={() => setView('main')}><AiSetup onStart={onStartAi} /></SubScreen>}
          {view === 'online' && <SubScreen title="ONLINE ROOM" onBack={() => setView('main')}><div className="text-sm text-emerald-200/70">Opening the lobby…</div></SubScreen>}
          {view === 'about' && (
            <SubScreen title="ABOUT" onBack={() => setView('main')}>
              <div className="space-y-3 text-sm text-emerald-100/85 leading-relaxed pb-6">
                <p>
                  <b className="text-amber-300">Chikicha</b> is a Filipino shedding card game. Combine your hand
                  into pairs, straights and Full Houses, climb over whatever is on the table, and don&apos;t be
                  the last one holding cards.
                </p>
                <p>2–4 players · 52-card deck · vs bots, over a Wi-Fi hotspot, or online with a room code.</p>
                <div className="rounded-xl bg-black/30 border border-amber-500/30 px-4 py-3 mt-2">
                  <div className="text-[10px] uppercase tracking-[0.2em] text-emerald-200/50">Developer</div>
                  <div className="text-amber-300 font-bold text-base tracking-wide">RYZISHIN</div>
                </div>
              </div>
            </SubScreen>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 overflow-y-auto" style={{ background: theme.base, touchAction: 'manipulation' }}>
      <div className="pointer-events-none fixed inset-0 opacity-45" style={{ background: themeVignette(theme, 1) }} />
      {/* decorative suit glyphs */}
      <div className="pointer-events-none absolute inset-0 opacity-[0.06] text-white text-8xl font-bold overflow-hidden" aria-hidden>
        <span className="absolute -left-4 top-16 rotate-12">♠</span>
        <span className="absolute right-0 top-40 -rotate-12">♥</span>
        <span className="absolute left-8 bottom-24 -rotate-6">♦</span>
        <span className="absolute right-6 bottom-10 rotate-6">♣</span>
      </div>

      <div className="relative z-10 min-h-full flex flex-col items-center px-5 py-8">
        <div className="text-center mb-8">
          <h1 className="text-4xl font-black tracking-[0.18em] text-amber-400 drop-shadow">CHIKICHA</h1>
          <p className="text-emerald-200/70 text-xs mt-2 tracking-wide">SHED YOUR CARDS · TAKE THE TABLE</p>
        </div>

        <div className="w-full max-w-sm space-y-2.5 flex-1">
          <MenuItem primary label="Play vs AI" sub="1–3 bot opponents, three difficulties" onClick={() => setView('ai-setup')} />
          <MenuItem label="Offline Multiplayer" sub="2–4 devices · WLAN hotspot · no internet" onClick={() => onNavigate('lan')} />
          <MenuItem label="Online Room" sub="Create or join with a room code (internet)" onClick={() => onNavigate('online')} />
          <MenuItem label="How to Play" sub="Rules, combinations, Baklay & instant wins" onClick={() => setView('rules')} />
          <MenuItem label="Statistics" sub={`Games: ${useProfile.getState().stats.gamesPlayed}`} onClick={() => setView('stats')} />
          <MenuItem label="Settings" sub={nickname ? `Nickname: ${nickname}` : 'Set your nickname'} onClick={() => setView('settings')} />
          <MenuItem label="About Chikicha" onClick={() => setView('about')} />
          <InstallAppButton />
        </div>

        <p className="text-[11px] text-emerald-200/50 mt-6 mb-2 text-center tracking-wide">
          Chikicha · RYZISHIN
        </p>
      </div>
    </div>
  )
}
