import { type Kana, type KanaRow, lookAlikes, ROWS, type Script } from './kana';

/**
 * Spaced repetition for the kana, in the spirit of Anki's SM-2, counted in questions
 * within a session and in real hours between sessions:
 *
 *  - Learning: a new or failed kana goes through short steps - it comes back after 1,
 *    then 3, then 6 other questions. Three right answers in a row graduate it
 *    (`LEARNED_BOX`).
 *  - Review: after that the gap grows by the card's ease (about x2.3 each time): 10, 23,
 *    53... questions. Fast answers raise the ease, slow ones lower it, so kana you hesitate
 *    on come back sooner than the ones you know at a glance.
 *  - Lapses: a miss (or running out of time) sends the card back to the first learning
 *    step and lowers its ease. Kana missed often ("leeches") get capped gaps and are
 *    always drilled against their look-alikes.
 *  - New kana are fed in gradually: at most `MAX_LEARNING` kana are in learning at once,
 *    the next new one waits until one of them graduates.
 *  - Between sessions every graduated card gets a real due date; overdue ones come first
 *    when you play again.
 *
 * Separately every card counts its streak of right answers in a row. A streak of
 * `MASTERY_STREAK` masters the kana for good: it is marked in the grimoire and stays
 * mastered even if it is missed later.
 *
 * Each script (hiragana, katakana) has its own deck, saved in localStorage.
 */

/** Learning steps: questions until a learning card comes back, for boxes 0, 1 and 2. */
const LEARN_STEPS = [1, 3, 6];
/** The gap (in questions) right after a card graduates. */
const GRADUATE_GAP = 10;
/** The longest gap, in questions. */
const MAX_GAP = 150;
/** Starting ease, its bounds, and the gap cap for leeches. */
const EASE = 2.3, MIN_EASE = 1.3, MAX_EASE = 3;
const LEECH_LAPSES = 4, LEECH_GAP = 20;
/** At most this many kana are being learned (not yet graduated) at the same time. */
const MAX_LEARNING = 4;
/** Real hours per question of gap, for the due date between sessions. */
const HOURS_PER_GAP = 0.6;
/** The highest box (only used for the colors of the progress grid). */
export const MAX_BOX = 5;
/** A card counts as learned from this box on; all unlocked cards must reach it to unlock the next row. */
export const LEARNED_BOX = 3;
/** Right answers in a row that master a kana for good. */
export const MASTERY_STREAK = 25;
/** Rows from this index on are voiced / combined kana (known shapes + marks). */
const FIRST_DERIVED_ROW = 10;
/** New kana get the highlighted answer and double time for this many questions. */
const HELPED_QUESTIONS = 2;
/** Once a card was answered right this often, it may also be asked the other way round. */
const REVERSE_AFTER = 2;

/** The learning state of one kana. */
export interface Card {
	/** The kana it is about. */
	kana: Kana;
	/** Leitner box, 0..MAX_BOX. */
	box: number;
	/** Question number at which it is due. */
	due: number;
	/** Times it was asked. */
	seen: number;
	/** Times it was answered right. */
	right: number;
	/** Times it was answered wrong or timed out. */
	wrong: number;
	/** Right answers in a row. */
	streak: number;
	/** Longest streak ever. */
	best: number;
	/** True once the streak reached MASTERY_STREAK; never lost. */
	mastered: boolean;
	/** Date.now() when it was last asked. */
	last: number;
	/** How fast the gap grows. */
	ease: number;
	/** The current gap, in questions (0 while learning). */
	gap: number;
	/** Times it was missed after it had graduated. */
	lapses: number;
	/** Date.now() at which it is due again in a later session (0 = not scheduled). */
	dueAt: number;
}

/** What is stored per card. */
type Saved = Pick<Card, 'box' | 'seen' | 'right' | 'wrong' | 'streak' | 'best' | 'mastered' | 'last' | 'ease' | 'gap' | 'lapses' | 'dueAt'>;

/** One question: the card and four answers to pick from. */
export interface Question {
	/** The card asked. */
	card: Card;
	/**
	 * False: the kana is shown, the answers are romaji. True (a reversed question): the
	 * romaji is shown and the answers are kana.
	 */
	reverse: boolean;
	/** Four answers in random order, one of them right. */
	options: string[];
	/** Index of the right answer in `options`. */
	answer: number;
	/** True for the first questions of a new kana: the game highlights the answer. */
	first: boolean;
	/** True if the kana was never asked before: the game shows its card first. */
	brandNew: boolean;
}

/**
 * @classdesc
 * The deck of all kana of one script and the scheduler that picks the next question.
 */
export class KanaDeck {
	/** All cards, in study order. */
	readonly cards: Card[];
	/** The rows of the script. */
	readonly rowList: KanaRow[];
	/** Number of unlocked rows. */
	rows = 1;
	/** Number of questions asked so far in this session. */
	private count = 0;
	/** The cards asked last, so the same kana is not asked again right away. */
	private recent: Card[] = [];
	/** localStorage key. */
	private readonly storage: string;

	/**
	 * Creates the deck and loads the saved progress.
	 *
	 * @param script - Which kana.
	 */
	constructor(readonly script: Script) {
		this.rowList = ROWS[script];
		this.storage = `dungeons-and-kanas-${script}-v1`;
		this.cards = this.rowList.flatMap(r => r.kana).map(kana => ({
			kana, box: 0, due: 0, seen: 0, right: 0, wrong: 0, streak: 0, best: 0, mastered: false, last: 0, ease: EASE, gap: 0, lapses: 0, dueAt: 0
		}));
		this.load();
	}

	/** The cards that can be asked: those of the unlocked rows. */
	get unlocked(): Card[] {
		const n = this.rowList.slice(0, this.rows).reduce((sum, r) => sum + r.kana.length, 0);
		return this.cards.slice(0, n);
	}

	/** How many unlocked cards are learned (box >= LEARNED_BOX). */
	get learned(): number {
		return this.unlocked.filter(c => c.box >= LEARNED_BOX).length;
	}

	/** How many cards are mastered (a streak of MASTERY_STREAK). */
	get mastered(): number {
		return this.cards.filter(c => c.mastered).length;
	}

	/**
	 * The share of unlocked kana that must be learned to unlock the next row: 80%, or
	 * 60% when the next row is made of known shapes (voiced, p-sounds and combined
	 * kana: the rows after the わ row).
	 */
	get threshold(): number {
		return this.rows >= FIRST_DERIVED_ROW ? 0.6 : 0.8;
	}

	/** Progress towards the next row: kana learned, and kana needed. */
	get progress(): { have: number; need: number } {
		const unlocked = this.unlocked;
		return { have: this.learned, need: Math.ceil(unlocked.length * this.threshold) };
	}

	/**
	 * True if enough unlocked kana are learned (see `threshold`), every one of them was
	 * met at least once and none is back at its very first step, and a row is left.
	 */
	canUnlock(): boolean {
		const unlocked = this.unlocked, { have, need } = this.progress;
		return this.rows < this.rowList.length && have >= need && unlocked.every(c => c.seen > 0 && c.box > 0);
	}

	/** The row a card belongs to. */
	rowOf(card: Card): KanaRow {
		return this.rowList.find(r => r.kana.includes(card.kana))!;
	}

	/**
	 * Unlocks the next row. Its cards are due at once, so they come up soon.
	 *
	 * @returns The new row's cards.
	 */
	unlock(): Card[] {
		const before = this.unlocked.length;
		this.rows = Math.min(this.rows + 1, this.rowList.length);
		const added = this.unlocked.slice(before);
		added.forEach((c, i) => { c.due = this.count + i; });
		this.save();
		return added;
	}

	/**
	 * Picks the next card and builds a question for it:
	 *
	 *  1. cards that are due, the most overdue (relative to their gap) first;
	 *  2. otherwise a new kana, if fewer than `MAX_LEARNING` are being learned;
	 *  3. otherwise the card that is due soonest.
	 *
	 * The last two cards asked are skipped, so answers are spread out (interleaving).
	 *
	 * @param reverse - Ask the other way round (romaji shown, kana answers), if the card
	 * is known well enough for it.
	 *
	 * @returns The question.
	 */
	next(reverse = false): Question {
		const unlocked = this.unlocked;
		const seen = unlocked.filter(c => c.seen > 0 && !this.recent.includes(c));
		const fresh = unlocked.filter(c => c.seen === 0);
		const learning = unlocked.filter(c => c.seen > 0 && c.box < LEARNED_BOX).length;
		// Due cards by how overdue they are relative to their own gap, so a review that
		// waited twice its gap beats a learning card that is one question late, and
		// reviews are never starved by a steady flow of learning cards
		const gapOf = (c: Card): number => c.box < LEARNED_BOX ? LEARN_STEPS[c.box] : Math.max(1, c.gap);
		const late = (c: Card): number => (this.count - c.due + 1) / gapOf(c);
		const due = seen.filter(c => c.due <= this.count).sort((a, b) => late(b) - late(a) || Math.random() - 0.5);
		let card: Card | undefined = due[0];
		// Every 4th question goes to the most overdue review, whatever is learning
		const reviews = due.filter(c => c.box >= LEARNED_BOX).sort((a, b) => a.due - b.due);
		if (reviews.length && this.count % 4 === 3) { card = reviews[0]; }
		if (!card && fresh.length && learning < MAX_LEARNING) { card = fresh[0]; }
		if (!card) { card = [...seen].sort((a, b) => a.due - b.due)[0] ?? fresh[0] ?? unlocked.find(c => c !== this.recent[this.recent.length - 1]) ?? unlocked[0]; }
		this.recent = [...this.recent, card].slice(-Math.min(2, Math.max(0, unlocked.length - 2)));
		return this.build(card, reverse && card.right >= REVERSE_AFTER);
	}

	/**
	 * Builds a question with three wrong answers: look-alike kana first (when unlocked),
	 * then other unlocked kana, then any kana. No two answers share a reading.
	 */
	private build(card: Card, reverse: boolean): Question {
		const right = card.kana.romaji;
		const wrong: Card[] = [];
		const add = (c: Card): void => {
			if (wrong.length < 3 && c.kana.romaji !== right && !wrong.some(w => w.kana.romaji === c.kana.romaji)) { wrong.push(c); }
		};
		const unlocked = this.unlocked;
		const shuffle = <T>(list: T[]): T[] => list.map(v => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).map(p => p[1]);
		for (const k of shuffle(lookAlikes(card.kana.kana))) {
			const other = unlocked.find(c => c.kana.kana === k);
			if (other && (card.lapses >= LEECH_LAPSES || Math.random() < 0.8)) { add(other); }
		}
		for (const c of shuffle(unlocked)) { add(c); }
		for (const c of shuffle(this.cards)) { add(c); }
		const all = shuffle([card, ...wrong]);
		const options = all.map(c => reverse ? c.kana.kana : c.kana.romaji);
		return { card, reverse, options, answer: all.indexOf(card), first: card.seen < HELPED_QUESTIONS, brandNew: card.seen === 0 };
	}

	/**
	 * Records the answer to a question and reschedules its card (see the top of the file).
	 *
	 * @param card - The card that was asked.
	 * @param ok - True if it was answered right in time.
	 * @param used - Optional. The share of the time limit used to answer, 0..1: fast
	 * answers make the gaps grow faster, slow ones slower. Default 0.5.
	 *
	 * @returns True if this answer just mastered the kana.
	 */
	answer(card: Card, ok: boolean, used = 0.5): boolean {
		this.count++;
		card.seen++;
		card.last = Date.now();
		let newlyMastered = false;
		let gap: number;
		if (ok) {
			card.right++;
			card.streak++;
			card.best = Math.max(card.best, card.streak);
			if (!card.mastered && card.streak >= MASTERY_STREAK) { card.mastered = newlyMastered = true; }
			const fast = used < 0.35, slow = used > 0.7;
			card.ease = Math.max(MIN_EASE, Math.min(MAX_EASE, card.ease + (fast ? 0.05 : slow ? -0.05 : 0)));
			if (card.box + 1 < LEARNED_BOX) {
				// Still learning: the next, longer step
				card.box++;
				gap = LEARN_STEPS[card.box];
			}
			else {
				// Graduated (or graduating now): the gap grows by the ease
				card.box = Math.min(card.box + 1, MAX_BOX);
				gap = card.gap ? card.gap * card.ease * (fast ? 1.3 : slow ? 0.7 : 1) : GRADUATE_GAP;
				gap = Math.min(card.lapses >= LEECH_LAPSES ? LEECH_GAP : MAX_GAP, Math.round(gap));
				card.gap = gap;
			}
		}
		else {
			card.wrong++;
			card.streak = 0;
			if (card.box >= LEARNED_BOX) { card.lapses++; }
			card.ease = Math.max(MIN_EASE, card.ease - 0.2);
			card.box = 0;
			card.gap = 0;
			gap = LEARN_STEPS[0];
		}
		card.due = this.count + gap + (gap > 5 ? Math.floor(Math.random() * 3) : 0);
		card.dueAt = card.box >= LEARNED_BOX ? Date.now() + gap * HOURS_PER_GAP * 3600000 : 0;
		this.save();
		return newlyMastered;
	}

	/** Forgets all progress of this script. */
	reset(): void {
		for (const c of this.cards) {
			Object.assign(c, { box: 0, due: 0, seen: 0, right: 0, wrong: 0, streak: 0, best: 0, mastered: false, last: 0, ease: EASE, gap: 0, lapses: 0, dueAt: 0 });
		}
		this.rows = 1;
		this.save();
	}

	/** Writes the progress to localStorage. */
	save(): void {
		const cards: Record<string, Saved> = {};
		for (const c of this.cards) {
			if (c.seen) {
				cards[c.kana.kana] = { box: c.box, seen: c.seen, right: c.right, wrong: c.wrong, streak: c.streak, best: c.best, mastered: c.mastered, last: c.last, ease: c.ease, gap: c.gap, lapses: c.lapses, dueAt: c.dueAt };
			}
		}
		try { localStorage.setItem(this.storage, JSON.stringify({ rows: this.rows, cards })); }
		catch { /* private mode: progress lives only for this page */ }
	}

	/**
	 * Reads the progress from localStorage and schedules the session: cards not seen for
	 * longer than their box allows are due now (lowest box first), the rest spread out.
	 */
	private load(): void {
		let data: { rows?: number; cards?: Record<string, Partial<Saved>> } = {};
		try { data = JSON.parse(localStorage.getItem(this.storage) ?? '{}'); }
		catch { data = {}; }
		this.rows = Math.max(1, Math.min(data.rows ?? 1, this.rowList.length));
		const now = Date.now();
		for (const c of this.cards) {
			const s = data.cards?.[c.kana.kana];
			if (s) { Object.assign(c, s); }
			// Learning cards and overdue cards are due now (learning first); the others
			// later in the session, in order of their due date
			if (!c.seen) { c.due = 0; }
			else if (c.box < LEARNED_BOX || c.dueAt <= now) { c.due = c.box; }
			else { c.due = Math.min(MAX_GAP, Math.round((c.dueAt - now) / 3600000 / HOURS_PER_GAP)); }
		}
	}
}
