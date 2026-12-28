/** Picks an emoji for a food or exercise from its name. Always shown beside the name, never instead of it. */
type Rule = readonly [emoji: string, words: string];

/** Checked against the whole name first: dishes and exceptions that a single ingredient word would get wrong. */
const WHOLE: readonly Rule[] = [
  ['🥓', 'bacon'], ['🍆', 'eggplants?|aubergines?'], ['🥜', 'peanut butter|nut butter|almond butter'],
  ['🌭', 'hot ?dogs?|frankfurters?'], ['🍔', '(?:ham|cheese)?burgers?'], ['🍕', 'pizzas?'], ['🥪', 'sandwich(?:es)?|toasties?|panini|sub'],
  ['🌯', 'burritos?|wraps?|fajitas?'], ['🌮', 'tacos?'], ['🥙', 'kebabs?|pitta?|gyros?|falafels?'], ['🍣', 'sushi'], ['🍜', 'ramen|noodles?|pho'],
  ['🍝', 'spaghetti|lasagn[ae]|bolognese|carbonara'], ['🍛', 'curry|curries|tikka|korma|biryani'], ['🍟', 'french fries|fries|chips and'],
  ['🥧', 'pies?|quiche'], ['🧁', 'cupcakes?|muffins?'], ['🍦', 'ice creams?'], ['🍿', 'popcorn'], ['🥞', 'pancakes?'], ['🧇', 'waffles?'],
  ['🥐', 'croissants?'], ['🥯', 'bagels?'], ['🍩', 'dough ?nuts?'], ['🍫', 'chocolates?|cocoa|nutella|brownies?'],
  ['🥥', 'coconuts?'], ['🍠', 'sweet potato(?:es)?'], ['🎃', 'pumpkins?|butternut'], ['🍵', 'green tea|matcha'],
];

/** Checked one comma-separated part at a time, because USDA names run from general to specific. */
const PARTS: readonly Rule[] = [
  ['🍲', 'soups?|stews?|chill?i con carne|casseroles?|broths?'], ['🥗', 'salads?|coleslaw'], ['🥣', 'cereals?|porridge|oatmeal|oats?|granola|muesli'],
  ['🎂', 'cakes?'], ['🍪', 'cookies?|biscuits?'], ['🍬', 'candy|candies|sweets|gum|sugars?'], ['🍮', 'puddings?|custards?|flan'], ['🥨', 'pretzels?'],
  ['🍎', 'apples?'], ['🍌', 'bananas?|plantains?'], ['🍓', 'strawberr(?:y|ies)|raspberr(?:y|ies)'], ['🫐', 'blueberr(?:y|ies)|blackberr(?:y|ies)|blackcurrants?'],
  ['🍒', 'cherr(?:y|ies)|cranberr(?:y|ies)'], ['🍇', 'grapes?|raisins?|sultanas?'], ['🍊', 'oranges?|tangerines?|satsumas?|clementines?|mandarins?|grapefruits?'],
  ['🍋', 'lemons?|limes?|lemonade'], ['🍐', 'pears?'], ['🍑', 'peach(?:es)?|nectarines?|apricots?|plums?'], ['🍍', 'pineapples?'], ['🥭', 'mango(?:e?s)?|papayas?'],
  ['🍉', 'watermelons?'], ['🍈', 'melons?'], ['🥝', 'kiwis?|kiwifruit'], ['🥑', 'avocados?|guacamole'], ['🫒', 'olives?|oils?'],
  ['🍅', 'tomato(?:es)?|ketchup|catsup'], ['🥕', 'carrots?|parsnips?'], ['🥦', 'broccoli|cauliflower'], ['🌽', 'corn|sweetcorn|maize'],
  ['🥒', 'cucumbers?|courgettes?|zucchini|pickles?|gherkins?'], ['🫑', 'peppers?'], ['🥔', 'potato(?:es)?|mash'], ['🧅', 'onions?|leeks?|shallots?'], ['🧄', 'garlic'],
  ['🍄', 'mushrooms?'], ['🥬', 'spinach|lettuce|kale|cabbages?|greens|chard|celery|rocket|arugula|sprouts?|asparagus|squash'],
  ['🫘', 'peas?|beans?|lentils?|chickpeas?|tofu|soy(?:beans?)?|hummus'], ['🥜', 'nuts?|peanuts?|almonds?|cashews?|walnuts?|hazelnuts?|pistachios?|pecans?|seeds?'],
  ['🥚', 'eggs?|omelettes?'], ['🍗', 'chicken|turkey|duck|poultry'], ['🥩', 'beef|steaks?|pork|lamb|veal|meat|mince|venison|goose|game'], ['🍖', 'ham|ribs?|gammon'], ['🌭', 'sausages?|salami|chorizo'],
  ['🦐', 'shrimps?|prawns?|crustaceans?|scampi'], ['🦀', 'crabs?|lobsters?'], ['🦪', 'mollusks?|mussels?|oysters?|clams?|squid'], ['🐟', 'fish|salmon|tuna|cod|haddock|mackerel|sardines?|trout'],
  ['🧀', 'cheeses?|cheddar|mozzarella|parmesan|feta'], ['🧈', 'butter|margarine|spreads?'], ['🥛', 'milk|yogh?urts?|cream|kefir|oat drink|whey'],
  ['🍚', 'rice|risotto|couscous|quinoa'], ['🍝', 'pasta|macaroni|penne'], ['🍞', 'breads?|toast|rolls?|buns?|loaf|crackers?|flour|wheat|tortillas?|naan'],
  ['☕', 'coffee|latte|cappuccino|espresso'], ['🫖', 'tea'], ['🍺', 'beers?|lager|ale|cider'], ['🍷', 'wine'], ['🥃', 'whisky|whiskey|gin|vodka|rum|spirits?'],
  ['🥤', 'cola|soda|carbonated|soft drinks?|smoothies?|shakes?|energy drink|squash drink'], ['🧃', 'juices?'], ['💧', 'water'],
  ['🍯', 'honey|syrups?|jams?|jell(?:y|ies)'], ['🧂', 'salt|spices?|sauces?|mayonnaise|mustard|dressing|gravy'], ['🍟', 'crisps|chips'],
  ['🍳', 'breakfast'], ['🥡', 'takeaway|takeout'], ['🍱', 'lunch'],
];

const EXERCISE: readonly Rule[] = [
  ['🏃', 'run|running|jog|jogging|treadmill|parkrun'], ['🚶', 'walk|walking|steps|stroll'], ['🚴', 'cycl(?:e|ing)|bik(?:e|ing)|spin(?:ning)?'],
  ['🏊', 'swim|swimming|lengths'], ['🧘', 'yoga|pilates|stretch(?:ing)?'], ['⚽', 'football|soccer'], ['🎾', 'tennis|padel'], ['🏸', 'badminton|squash'],
  ['🏀', 'basketball|netball'], ['🥾', 'hik(?:e|ing)'], ['🧗', 'climb(?:ing)?|boulder(?:ing)?'], ['🚣', 'row|rowing'], ['🥊', 'box(?:ing)?|martial arts|judo|karate'],
  ['💃', 'danc(?:e|ing)|zumba'], ['⛷️', 'ski(?:ing)?'], ['⛳', 'golf'], ['🏋️', 'gym|weights?|lift(?:ing)?|strength|crossfit'],
];

const compile = (rules: readonly Rule[]) => rules.map(([emoji, words]) => [emoji, new RegExp(`\\b(?:${words})\\b`, 'i')] as const);
const whole = compile(WHOLE), parts = compile(PARTS), exercise = compile(EXERCISE);
const cache = new Map<string, string | undefined>();

function match(name: string): string | undefined {
  const dish = whole.find(([, r]) => r.test(name));
  if (dish) return dish[0];
  for (const part of name.split(',')) {
    // The word that comes first in the part wins, so "chicken with rice" is chicken.
    let best: { at: number; emoji: string } | undefined;
    for (const [emoji, r] of parts) {
      const at = part.search(r);
      if (at >= 0 && (!best || at < best.at)) best = { at, emoji };
    }
    if (best) return best.emoji;
  }
  return undefined;
}

export const PLATE = '🍽️';
export const FLEX = '💪';

export function foodEmoji(name: string): string {
  if (!cache.has(name)) cache.set(name, match(name));
  return cache.get(name) ?? PLATE;
}

export function exerciseEmoji(name: string): string {
  return exercise.find(([, r]) => r.test(name))?.[0] ?? FLEX;
}

export function entryEmoji(entry: { kind: 'food' | 'quick' | 'exercise'; name: string }): string {
  return entry.kind === 'exercise' ? exerciseEmoji(entry.name) : foodEmoji(entry.name);
}
