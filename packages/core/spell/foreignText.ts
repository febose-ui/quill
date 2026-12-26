/**
 * Finds lines written in another language, so an English checker does not
 * underline every word of them. It compares very common function words: a line
 * in Portuguese is full of "com", "uma" and "não" whatever its topic, while a
 * badly misspelled English line still contains "the", "to" and "my".
 *
 * Kept in step with packages/engine/src/utils/foreign-text.ts, which the offline
 * packages cannot import.
 */
const words = (list: string) => list.split(' ');

/** Words that are also common in English ("a", "me", "on", "die") are left out. */
const FOREIGN = new Set([
  // Portuguese
  ...words(
    'o os um uma uns umas ao aos à às da das dos na nas pelo pela com sem sob não nao sim mais mas também porque quando onde como que quem se já ainda muito muita bem eu tu ele ela nós eles elas você vocês meu minha seu sua nosso é são está estão estava foi ser ter tem tinha isso isto este esta esse essa até para por depois hoje ontem amanhã tudo todos',
  ),
  // Spanish
  ...words(
    'el la los las una unos unas al del con sin y pero también cuando donde cómo qué quién ya muy yo él ella nosotros ellos usted mi su sus nuestro es son está están era fue ser tener tiene eso esto hasta después hoy ayer mañana todo lo le les',
  ),
  // French
  ...words(
    "le une des du aux et ou où mais avec sans dans sur pour par pas ne plus très je il elle nous vous ils elles mon ma mes ses ce cette ces est sont était être avoir ont qui c'est j'ai aussi hier aujourd'hui parce qu'il suis",
  ),
  // German
  ...words(
    'der das den dem des ein eine einen einem einer und oder aber mit ohne auf für von zu zum zur im ist sind nicht auch sehr ich du er sie wir ihr mein meine sein wenn weil dass wie wo hier heute gestern haben habe hat wurde',
  ),
  // Italian
  ...words(
    'gli uno di della dello degli delle nel nella con senza ma anche perché quando dove che chi più molto io lui lei noi loro mio suo è sono era essere avere ho hanno questo questa fino dopo oggi ieri domani',
  ),
  // Dutch
  ...words(
    'het een van en met zonder maar ook niet zeer ik jij hij zij wij jullie mijn zijn haar als omdat dat dit deze waar hier heeft hebben wordt naar voor',
  ),
]);

const ENGLISH = new Set(
  words(
    'the an and or but if of to in on at by for from with without about into over is are was were be been has have had do does did not no i you he she it we they me him her us them my your his its our their this that these those there here what which who when where why how can could will would should may might must so than then very just also as because',
  ),
);

/** Also parts of names: "Maria da Silva", "Vincent van der Berg". */
const NAME_PARTS = new Set(words('da das dos del della den der di du la las los le van von'));

const MIN_FOREIGN_WORDS = 2;
const MIN_FOREIGN_SHARE = 0.2;

export function isForeignLine(line: string): boolean {
  let total = 0;
  let foreign = 0;
  let english = 0;
  let inName = false;
  for (const [token] of line.replace(/’/g, "'").matchAll(/\p{L}[\p{L}\p{M}']*/gu)) {
    const word = token.toLowerCase();
    const isNamePart: boolean = inName && NAME_PARTS.has(token);
    inName = isNamePart || /^\p{Lu}/u.test(token);
    total++;
    if (FOREIGN.has(word) && !isNamePart) foreign++;
    if (ENGLISH.has(word)) english++;
  }
  return (
    foreign >= MIN_FOREIGN_WORDS && foreign > 2 * english && foreign / total >= MIN_FOREIGN_SHARE
  );
}
