import { startGame } from './game';

// "Dungeons & Kanas": a portrait, one finger dungeon crawler that teaches hiragana and katakana.
// The HUD is Phaser Text in the page's pixel font: wait for it, so the first texts
// are not drawn with a fallback font.
// The Japanese font is warmed up too, so kana never pop in late in a fight.
const fonts = ['20px "Pixelify Sans"', '20px "Noto Sans JP"', '20px "Hiragino Sans"', '20px "Yu Gothic"'];
void Promise.allSettled(fonts.map(f => document.fonts.load(f, 'あア'))).then(() => startGame('kana', { portrait: true }));
