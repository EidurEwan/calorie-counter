export type Tone = 'white' | 'main' | 'protein' | 'carbs' | 'fat' | 'move';

/** An emoji on a round sticker. Decorative: the words beside it carry the meaning. */
export function Sticker({ emoji, tone = 'white', size = 'md' }: { emoji: string; tone?: Tone; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  return <span className={`sticker sticker-${size} tone-${tone}`} aria-hidden="true"><span className="emoji">{emoji}</span></span>;
}

/** A bare emoji, for use on a surface that is already white. */
export function Emoji({ children }: { children: string }) {
  return <span className="emoji" aria-hidden="true">{children}</span>;
}
