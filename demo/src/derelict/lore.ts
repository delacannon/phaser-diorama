/** The story of the first level: briefing, logs, radio chatter. All original. */

export const TITLE = 'D E R E L I C T';
export const SUBTITLE = 'VIGIL OF ASHES  -  I. THE BREACH';

export const BRIEFING = [
	'Four hundred and twelve years ago the pilgrim-cathedral',
	'VIGIL OF SAINT ASHRA vanished with nine thousand souls aboard.',
	'Now it drifts back into charted space, fused into a mountain of wrecks.',
	'',
	'You are Brother-Sergeant KAEL VARRO of the Ashen Wardens.',
	'Your torpedo has breached deck nine. Your squad did not survive the impact.',
	'',
	'Recover the RELIC CORE from the reliquary behind the chapel-bridge',
	'and return to the torpedo. Something on this wreck is still alive.'
];

export const CONTROLS =
	'WASD move   Mouse / arrows look   Click / Space fire   R reload\n' +
	'1/2/Q weapons   E use   M map   Shift run';

/** A log found on a data-slate. */
export interface Log { title: string; text: string }

/** The data-slates, by id (see map.ts). */
export const LOGS: Log[] = [
	{
		title: 'Pilgrim Ines Corhalt - diary, day 211 of the Crossing',
		text:
			'The choir has not sung since the jump went wrong. The Captain says the stars outside\n' +
			'are only a fault in the viewports. Brother Tamsin says they are not stars at all.\n\n' +
			'Things move in the air ducts at night. The deck wardens laugh and call them rats.\n' +
			'Rats do not scratch in fours.\n\n' +
			'They sealed the reliquary today. Nobody will say why. I will pray at the hub shrine\n' +
			'until the lights come back.'
	},
	{
		title: 'Brother Halvard, Ashen Wardens - vox log (37 years ago)',
		text:
			'Second boarding attempt. Brother Oyen is gone. Sister Edda of the pilgrim\n' +
			'remnant found us - she has hidden on this wreck since she was a child.\n\n' +
			'She knows the vault cipher. She gave me the first two runes before the brood\n' +
			'took her into the nest:  SEVEN.  THREE.\n\n' +
			'The rest she carved where they dragged her. I have the flamer. I have one leg.\n' +
			'Whoever reads this - take the fire. The nest growth burns. Nothing else does.'
	},
	{
		title: 'Engine-Warden Oskarr Venn - maintenance slate',
		text:
			'For the apprentices, again, since none of you listen:\n\n' +
			'The forward bulkhead breakers wake ONLY to the Litany of Waking.\n' +
			'Read the four breakers from the hatch side, left to right:\n\n' +
			'    "The First stands.  The Second kneels.\n' +
			'     The Third stands.  The Fourth stands."\n\n' +
			'Stand = lever UP. Kneel = lever DOWN. Wrong order trips the relay and you\n' +
			'start over. And keep the duct grates closed. Something keeps opening them.'
	},
	{
		title: 'Carved into the resin, in a child\'s letters',
		text:
			'EDDA WAS HERE  EDDA IS STILL HERE\n\n' +
			'THE SAINT KEEPS HER HEART BEHIND FOUR RUNES\n' +
			'HALVARD HAS THE FIRST TWO\n' +
			'THE LAST TWO ARE THE YEAR I WAS BORN ON THE VIGIL\n' +
			'ONE ... NINE\n\n' +
			'THEY ARE NOT ANIMALS. THEY ARE LISTENING FOR THE HEART.\n' +
			'IF YOU TAKE IT THEY WILL ALL WAKE UP.  ALL OF THEM.  HER TOO.'
	},
	{
		title: 'Captain Ysolde Marr - final entry',
		text:
			'Let this be the confession of the Vigil.\n\n' +
			'At the dead world of Kethe we took the Relic Core from its tomb. A star-heart, the\n' +
			'priests said: it would guide us home through any storm. It did not guide us home.\n' +
			'It called. And the brood came aboard with it, sleeping in the cargo, and woke.\n\n' +
			'I have sealed the Core in the reliquary behind the bridge. Without its song they\n' +
			'sleep. To whoever finds this: if you open that vault, run. Do not stop. The Mother\n' +
			'will come for what she thinks is hers.'
	}
];

/** Radio lines from the strike cruiser in orbit, keyed by event. */
export const VOX: Record<string, string> = {
	start: 'VOX - Varro, this is the Ember Oath. Your squad\'s life signs are gone. Proceed alone. Find the Core.',
	firstContact: 'VOX - Movement on your auspex. Purge it, Brother.',
	powerHint: 'VOX - Bulkhead east of the hub has no power. Engineering is south.',
	leverWrong: 'The relay sparks and every breaker drops back. Wrong sequence.',
	power: 'Power restored. The forward bulkhead grinds open. Lights flicker across the deck.',
	biomassNoFire: 'A wall of living biomass. Bolts would only feed it. You need fire.',
	biomassBurn: 'The biomass shrieks and burns away.',
	keypadHint: 'VOX - Vault cipher is four runes. Search the wreck for it.',
	vault: 'The reliquary vault unseals with a hiss of ancient air.',
	relic: 'VOX - The Core is singing on every band. Varro - the whole wreck is waking up. RUN.',
	mother: 'VOX - Massive bio-sign in the chapel! That is no drone. Do not engage - get out!',
	extractNoRelic: 'The torpedo\'s reverse thrusters are primed. Not without the Relic Core.',
	ammoLow: 'Ammunition low.',
	flamer: 'Brother Halvard\'s flamer. Promethium tank half full. Press 2.'
};
