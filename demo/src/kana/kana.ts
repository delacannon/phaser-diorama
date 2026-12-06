/**
 * The kana of "Dungeons & Kanas", in the order they are usually studied: the gojūon rows
 * (a, ka, sa, ...), then the voiced rows with dakuten / handakuten, then the combined
 * sounds (yōon). One row is unlocked at a time; see `KanaDeck.canUnlock()`.
 *
 * Romaji are Hepburn, the way beginners type them (し shi, ち chi, つ tsu, ふ fu, を wo).
 */

/** One hiragana with its reading and a memory hook shown when it is introduced. */
export interface Kana {
	/** The hiragana, one or two characters. */
	kana: string;
	/** The reading in romaji; this is the answer. */
	romaji: string;
	/** A short picture to remember the shape by. */
	hint: string;
}

/** A row of kana that is unlocked together. */
export interface KanaRow {
	/** Name of the row, shown on the unlock screen. */
	name: string;
	/** The kana of the row, in order. */
	kana: Kana[];
}

/** Shorthand to write the rows compactly: [kana, romaji, hint]. */
type Entry = [string, string, string];

/** Turns a list of entries into a row. */
function row(name: string, entries: Entry[]): KanaRow {
	return { name, kana: entries.map(([kana, romaji, hint]) => ({ kana, romaji, hint })) };
}

/** The two scripts that can be learned. */
export type Script = 'hiragana' | 'katakana';

/** All hiragana rows, in study order. */
export const HIRAGANA: KanaRow[] = [
	row('あ row · vowels', [
		['あ', 'a', 'An Apple with a stem and a big loop'],
		['い', 'i', 'Two Eels swimming side by side'],
		['う', 'u', 'A U-shaped bowl lying on its side, with a lid'],
		['え', 'e', 'An Exotic bird with a crest on its head'],
		['お', 'o', 'A golf ball (O) and a flag: "Oh, a hole in one!"']
	]),
	row('か row · k', [
		['か', 'ka', 'A Karate kick with a fist (the stroke) beside it'],
		['き', 'ki', 'A Key with two teeth'],
		['く', 'ku', 'A Cuckoo\'s open beak: < '],
		['け', 'ke', 'A Keg on its side next to a stick'],
		['こ', 'ko', 'Two Coy fish (koi) swimming'],
	]),
	row('さ row · s', [
		['さ', 'sa', 'A Sign post with a curvy base'],
		['し', 'shi', 'A long hair on SHE\'s head: a hook'],
		['す', 'su', 'A Swing with a loop at the end'],
		['せ', 'se', 'A mouth with a SEt of teeth and a tongue'],
		['そ', 'so', 'A zig-zag thread: SOw it'],
	]),
	row('た row · t', [
		['た', 'ta', 'The letters t and a: TA'],
		['ち', 'chi', 'A CHEerleader with a pom-pom (like a 5)'],
		['つ', 'tsu', 'A TSUnami wave rolling'],
		['て', 'te', 'A TElescope tilted downwards'],
		['と', 'to', 'A TOe with a splinter in it'],
	]),
	row('な row · n', [
		['な', 'na', 'A Nun praying in front of a cross'],
		['に', 'ni', 'A kNEE next to two lines: "ni" = 2'],
		['ぬ', 'nu', 'NOOdles with a chopstick and a loop'],
		['ね', 'ne', 'A NEst with a cat curled at the end'],
		['の', 'no', 'A NO-entry sign: one swirl'],
	]),
	row('は row · h', [
		['は', 'ha', 'Someone laughing HA with a pole'],
		['ひ', 'hi', 'A big smile: HEE hee'],
		['ふ', 'fu', 'Mount FUji with a few clouds'],
		['へ', 'he', 'A HEllo from a little mountain: ^'],
		['ほ', 'ho', 'A HOly pole with a loop and two crossbars'],
	]),
	row('ま row · m', [
		['ま', 'ma', 'A MAma with two crossbars and a loop'],
		['み', 'mi', 'The number 21: "ME at 21"'],
		['む', 'mu', 'A cow going MOO with its tail'],
		['め', 'me', 'An eye (MEdusa) with a loop: like ぬ without the hook'],
		['も', 'mo', 'A fish hook catching MOre fish'],
	]),
	row('や row · y', [
		['や', 'ya', 'A YAk with horns'],
		['ゆ', 'yu', 'A UNIque fish with a line through it: YU'],
		['よ', 'yo', 'A YO-yo hanging from a finger'],
	]),
	row('ら row · r', [
		['ら', 'ra', 'A RAbbit sitting, ears up'],
		['り', 'ri', 'A pair of REEds by the river'],
		['る', 'ru', 'A ROUte that loops at the end (る has a loop)'],
		['れ', 're', 'A man kneeling, RE-tying his shoe'],
		['ろ', 'ro', 'A ROad with no loop (unlike る)'],
	]),
	row('わ row · w, ん', [
		['わ', 'wa', 'A WAsp: like ね but without the curl'],
		['を', 'wo', 'A man WOah-ing as he falls'],
		['ん', 'n', 'A cursive lowercase N'],
	]),
	row('が row · g (dakuten)', [
		['が', 'ga', 'か + two dots: the k becomes G'],
		['ぎ', 'gi', 'き + dots: GI'],
		['ぐ', 'gu', 'く + dots: GU'],
		['げ', 'ge', 'け + dots: GE'],
		['ご', 'go', 'こ + dots: GO'],
	]),
	row('ざ row · z', [
		['ざ', 'za', 'さ + dots: ZA'],
		['じ', 'ji', 'し + dots: JI'],
		['ず', 'zu', 'す + dots: ZU'],
		['ぜ', 'ze', 'せ + dots: ZE'],
		['ぞ', 'zo', 'そ + dots: ZO'],
	]),
	row('だ row · d', [
		['だ', 'da', 'た + dots: DA'],
		['ぢ', 'ji', 'ち + dots: also read JI (rare)'],
		['づ', 'zu', 'つ + dots: also read ZU (rare)'],
		['で', 'de', 'て + dots: DE'],
		['ど', 'do', 'と + dots: DO'],
	]),
	row('ば row · b', [
		['ば', 'ba', 'は + dots: BA'],
		['び', 'bi', 'ひ + dots: BI'],
		['ぶ', 'bu', 'ふ + dots: BU'],
		['べ', 'be', 'へ + dots: BE'],
		['ぼ', 'bo', 'ほ + dots: BO'],
	]),
	row('ぱ row · p (handakuten)', [
		['ぱ', 'pa', 'は + a little circle: PA'],
		['ぴ', 'pi', 'ひ + circle: PI'],
		['ぷ', 'pu', 'ふ + circle: PU'],
		['ぺ', 'pe', 'へ + circle: PE'],
		['ぽ', 'po', 'ほ + circle: PO'],
	]),
	row('きゃ · combined k / g', [
		['きゃ', 'kya', 'き + small ゃ: KI + YA = KYA'],
		['きゅ', 'kyu', 'き + small ゅ: KYU'],
		['きょ', 'kyo', 'き + small ょ: KYO (like Tokyo)'],
		['ぎゃ', 'gya', 'ぎ + small ゃ: GYA'],
		['ぎょ', 'gyo', 'ぎ + small ょ: GYO (gyoza)'],
	]),
	row('しゃ · combined sh / j', [
		['しゃ', 'sha', 'し + small ゃ: SHA'],
		['しゅ', 'shu', 'し + small ゅ: SHU'],
		['しょ', 'sho', 'し + small ょ: SHO'],
		['じゃ', 'ja', 'じ + small ゃ: JA'],
		['じょ', 'jo', 'じ + small ょ: JO'],
	]),
	row('ちゃ · combined ch / n', [
		['ちゃ', 'cha', 'ち + small ゃ: CHA (matcha)'],
		['ちゅ', 'chu', 'ち + small ゅ: CHU'],
		['ちょ', 'cho', 'ち + small ょ: CHO'],
		['にゃ', 'nya', 'に + small ゃ: NYA, a cat\'s meow'],
		['にょ', 'nyo', 'に + small ょ: NYO'],
	]),
	row('ひゃ · combined h / b / p / m / r', [
		['ひゃ', 'hya', 'ひ + small ゃ: HYA'],
		['びょ', 'byo', 'び + small ょ: BYO'],
		['ぴゃ', 'pya', 'ぴ + small ゃ: PYA'],
		['みゃ', 'mya', 'み + small ゃ: MYA'],
		['りょ', 'ryo', 'り + small ょ: RYO (ryokan)'],
	])
];

/** Shorthand for derived kana: [kana, romaji, base kana it is made from]. */
type Derived = [string, string, string];

/** A row of kana made from others: voiced (dakuten), p (handakuten) or combined (yōon). */
function derived(name: string, how: 'dots' | 'circle' | 'small', entries: Derived[]): KanaRow {
	return row(name, entries.map(([kana, romaji, base]) => [kana, romaji, how === 'small'
		? `${base} + small ${kana.slice(1)}: ${romaji.toUpperCase()}`
		: `${base} + ${how === 'dots' ? 'two dots' : 'a little circle'}: ${romaji.toUpperCase()}`]));
}

/** All katakana rows, in study order. */
export const KATAKANA: KanaRow[] = [
	row('ア row · vowels', [
		['ア', 'a', 'An Axe chopping down: A'],
		['イ', 'i', 'An Easel leaning on a stick'],
		['ウ', 'u', 'う wearing a crown on top'],
		['エ', 'e', 'An Elevator: two floors and a shaft'],
		['オ', 'o', 'An Opera singer with arms out']
	]),
	row('カ row · k', [
		['カ', 'ka', 'か without its dot'],
		['キ', 'ki', 'A Key with two teeth (き without the bottom)'],
		['ク', 'ku', 'A Cook\'s hook: a short roof bending down'],
		['ケ', 'ke', 'A Keg on a stand: like a lowercase k'],
		['コ', 'ko', 'The Corner of a box']
	]),
	row('サ row · s', [
		['サ', 'sa', 'A SAw with two handles'],
		['シ', 'shi', 'SHE smiles: dots on the side, the stroke goes UP'],
		['ス', 'su', 'A SUperhero running, cape flying'],
		['セ', 'se', 'Like せ, a SEt of teeth'],
		['ソ', 'so', 'SO sad: dots on top, the stroke falls DOWN like a tear']
	]),
	row('タ row · t', [
		['タ', 'ta', 'ク with an extra line inside: TA'],
		['チ', 'chi', 'A CHEerleader: the number 千 (thousand)'],
		['ツ', 'tsu', 'TSUnami: dots on top, the wave falls from above'],
		['テ', 'te', 'A TElephone pole with a wire'],
		['ト', 'to', 'A TOtem pole with one branch']
	]),
	row('ナ row · n', [
		['ナ', 'na', 'A kNife crossing a line: NA'],
		['ニ', 'ni', 'Two lines: ni = 2'],
		['ヌ', 'nu', 'Chopsticks in NOOdles'],
		['ネ', 'ne', 'A NEcklace with a cross'],
		['ノ', 'no', 'One slash: NO!']
	]),
	row('ハ row · h', [
		['ハ', 'ha', 'HA ha! Two lines spreading like a laugh'],
		['ヒ', 'hi', 'A HEEl: a sideways chair'],
		['フ', 'fu', 'The slope of Mount FUji'],
		['ヘ', 'he', 'Same as へ: a little HEll mountain'],
		['ホ', 'ho', 'A HOly cross with two drops']
	]),
	row('マ row · m', [
		['マ', 'ma', 'A MAt rolled into a hook'],
		['ミ', 'mi', 'Three slanted lines: ME, ME, ME'],
		['ム', 'mu', 'A cow\'s nose: MOO'],
		['メ', 'me', 'An X marks the spot for MEdusa'],
		['モ', 'mo', 'Like も: MOre fish on the hook']
	]),
	row('ヤ row · y', [
		['ヤ', 'ya', 'A YAk\'s horn, like や'],
		['ユ', 'yu', 'A U-turn: YU'],
		['ヨ', 'yo', 'A backwards E: YO-yo']
	]),
	row('ラ row · r', [
		['ラ', 'ra', 'A RAbbit\'s flat ears and back'],
		['リ', 'ri', 'Two REEds, like り'],
		['ル', 'ru', 'Two ROOts, one kicking out'],
		['レ', 're', 'A Leg kicking: RE'],
		['ロ', 'ro', 'A ROad sign: a square box']
	]),
	row('ワ row · w, ン', [
		['ワ', 'wa', 'A WAter cup'],
		['ヲ', 'wo', 'WOah: a hook with an extra bar'],
		['ン', 'n', 'Like ソ, but the stroke goes UP: N']
	]),
	derived('ガ row · g (dakuten)', 'dots', [['ガ', 'ga', 'カ'], ['ギ', 'gi', 'キ'], ['グ', 'gu', 'ク'], ['ゲ', 'ge', 'ケ'], ['ゴ', 'go', 'コ']]),
	derived('ザ row · z', 'dots', [['ザ', 'za', 'サ'], ['ジ', 'ji', 'シ'], ['ズ', 'zu', 'ス'], ['ゼ', 'ze', 'セ'], ['ゾ', 'zo', 'ソ']]),
	derived('ダ row · d', 'dots', [['ダ', 'da', 'タ'], ['ヂ', 'ji', 'チ'], ['ヅ', 'zu', 'ツ'], ['デ', 'de', 'テ'], ['ド', 'do', 'ト']]),
	derived('バ row · b', 'dots', [['バ', 'ba', 'ハ'], ['ビ', 'bi', 'ヒ'], ['ブ', 'bu', 'フ'], ['ベ', 'be', 'ヘ'], ['ボ', 'bo', 'ホ']]),
	derived('パ row · p (handakuten)', 'circle', [['パ', 'pa', 'ハ'], ['ピ', 'pi', 'ヒ'], ['プ', 'pu', 'フ'], ['ペ', 'pe', 'ヘ'], ['ポ', 'po', 'ホ']]),
	derived('キャ · combined k / g', 'small', [['キャ', 'kya', 'キ'], ['キュ', 'kyu', 'キ'], ['キョ', 'kyo', 'キ'], ['ギャ', 'gya', 'ギ'], ['ギョ', 'gyo', 'ギ']]),
	derived('シャ · combined sh / j', 'small', [['シャ', 'sha', 'シ'], ['シュ', 'shu', 'シ'], ['ショ', 'sho', 'シ'], ['ジャ', 'ja', 'ジ'], ['ジョ', 'jo', 'ジ']]),
	derived('チャ · combined ch / n', 'small', [['チャ', 'cha', 'チ'], ['チュ', 'chu', 'チ'], ['チョ', 'cho', 'チ'], ['ニャ', 'nya', 'ニ'], ['ニョ', 'nyo', 'ニ']]),
	derived('ヒャ · combined h / b / p / m / r', 'small', [['ヒャ', 'hya', 'ヒ'], ['ビョ', 'byo', 'ビ'], ['ピャ', 'pya', 'ピ'], ['ミャ', 'mya', 'ミ'], ['リョ', 'ryo', 'リ']])
];

/** The rows of a script. */
export const ROWS: Record<Script, KanaRow[]> = { hiragana: HIRAGANA, katakana: KATAKANA };

/**
 * Pairs of kana that learners mix up. When one of them is asked and the other is already
 * unlocked, its romaji is offered as one of the wrong answers, so the player has to tell
 * them apart instead of guessing by elimination.
 */
const CONFUSABLE: string[][] = [
	['さ', 'ち', 'き'], ['ぬ', 'め'], ['ね', 'れ', 'わ'], ['る', 'ろ'], ['は', 'ほ', 'ま'],
	['い', 'り', 'こ'], ['あ', 'お', 'め'], ['し', 'つ', 'そ'], ['く', 'へ'], ['う', 'ら', 'つ'],
	['て', 'そ'], ['ん', 'そ'], ['に', 'こ', 'た'], ['ゆ', 'よ'], ['む', 'す'],
	['じ', 'ぢ'], ['ず', 'づ'], ['ば', 'ぱ'], ['び', 'ぴ'], ['ぶ', 'ぷ'], ['べ', 'ぺ'], ['ぼ', 'ぽ'],
	['しゃ', 'ちゃ', 'じゃ'], ['しょ', 'ちょ', 'じょ'], ['きゃ', 'ぎゃ'], ['きょ', 'ぎょ'],
	// Katakana
	['シ', 'ツ'], ['ソ', 'ン', 'リ'], ['ク', 'ケ', 'タ', 'ワ'], ['ス', 'ヌ', 'フ'], ['ウ', 'ワ', 'フ'], ['コ', 'ユ', 'ロ'],
	['チ', 'テ', 'ナ'], ['ノ', 'メ', 'ソ'], ['ア', 'マ', 'ヤ'], ['エ', 'ニ', 'ユ'], ['ル', 'レ', 'ハ'], ['ラ', 'ヲ', 'フ'],
	['セ', 'ヤ', 'サ'], ['キ', 'チ', 'モ'], ['ヒ', 'ト', 'イ'], ['オ', 'ホ', 'ネ'], ['ム', 'ス'], ['ジ', 'ヂ'], ['ズ', 'ヅ'],
	['シャ', 'ジャ', 'チャ'], ['ショ', 'ジョ', 'チョ']
];

/**
 * The kana that look like the given one.
 *
 * @param kana - A hiragana from `ALL_KANA`.
 *
 * @returns The other members of its look-alike groups (may be empty).
 */
export function lookAlikes(kana: string): string[] {
	const out = new Set<string>();
	for (const group of CONFUSABLE) {
		if (group.includes(kana)) { group.forEach(k => k !== kana && out.add(k)); }
	}
	return [...out];
}

/** The font stack for kana: system fonts that have Japanese glyphs. */
export const KANA_FONT = '"Noto Sans JP", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", "Noto Sans CJK JP", sans-serif';
