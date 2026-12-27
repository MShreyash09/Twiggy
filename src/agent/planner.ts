import { z } from 'zod'
import { allergens, diets, type Usage } from '../contracts.ts'

export const planSchema = z.strictObject({
  action: z.enum([
    'clarify',
    'find',
    'suggest',
    'swap',
    'quantity',
    'remove',
    'cart',
    'checkout',
    'track',
    'cancel',
  ]),
  message: z.string().max(600).optional().describe('Your reply to the user. Only for clarify'),
  query: z.string().max(100).optional().describe('Dish name or restaurant name including number'),
  cuisine: z.string().max(60).optional(),
  quantity: z.int().min(1).max(50).optional(),
  target: z.string().max(60).optional().describe('Existing item to edit'),
  maxTotal: z.int().positive().max(100000).optional(),
  maxMinutes: z.int().positive().max(1440).optional(),
  minSpice: z.int().min(0).max(5).optional(),
  maxSpice: z.int().min(0).max(5).optional(),
  diet: z.enum(diets).optional(),
  exclude: z.array(z.enum(allergens)).optional(),
})
export type Plan = z.infer<typeof planSchema>
export type Turn = { user: string; genie: string }
export type Facts = { user: string; outcome: string; facts: string; history: Turn[] }
export interface Planner {
  plan(text: string, history?: Turn[]): Promise<{ plan: Plan; usage: Usage }>
  /** Optional opening line for a result. Prices, address and approval text stay in code. */
  compose?(facts: Facts): Promise<{ text: string; usage: Usage } | undefined>
}
const numbers: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  ten: 10,
  ek: 1,
  do: 2,
  teen: 3,
}
const dishes = [
  'hyderabadi chicken biryani',
  'chicken biryani',
  'paneer biryani',
  'veg dum biryani',
  'egg biryani',
  'mutton biryani',
  'egg fried rice',
  'schezwan fried rice',
  'fried rice',
  'chilli paneer',
  'kadai paneer',
  'paneer butter masala',
  'butter chicken',
  'prawn curry',
  'crab masala',
  'fish fry',
  'mysore masala dosa',
  'masala dosa',
  'idli sambar',
  'jeera rice',
  'lemon rice',
  'rava upma',
  'medu vada',
  'gulab jamun',
  'peanut chikki',
  'rasmalai',
  'dal makhani',
  'vada pav',
  'pav bhaji',
  'pani puri',
  'veg manchurian',
  'hakka noodles',
  'biryani',
  'dosa',
  'idli',
  'paratha',
  'paneer',
  'chicken',
  'prawn',
  'noodles',
  'brownie',
  'salad',
  'rice',
  'thali',
  'pizza',
  'burger',
  'sushi',
  'pasta',
  'egg',
]
const cuisines = [
  'south indian',
  'north indian',
  'chinese',
  'desserts',
  'street food',
  'seafood',
  'healthy',
]
const allergyWords: Record<(typeof allergens)[number], RegExp> = {
  dairy: /\b(dairy|milk|lactose)\b/,
  peanut: /\b(peanuts?|moongfali|nuts?)\b/,
  tree_nut: /\b(tree[ _-]?nuts?|cashews?|almonds?|nuts?)\b/,
  egg: /\beggs?\b/,
  soy: /\b(soy|soya)\b/,
  gluten: /\b(gluten|wheat)\b/,
  shellfish: /\b(shellfish|prawns?|shrimp|crabs?)\b/,
}
export function parseLocal(text: string): Plan {
  const t = text
    .toLowerCase()
    .replace(/(\d),(\d{3})/g, '$1$2')
    .replace(/biryanis/g, 'biryani')
    .replace(/\bdessert\b/g, 'desserts')
    .replace(/non[- ]veg(etarian)?/g, 'nonveg')
    .replace(/^(?:ise |isko )?(ek|do|teen) kar do[.!]?$/, 'make it $1')
    .replace(/\b(?:sujhao|dikhao|batao)\b/g, 'suggest')
    .replace(/\bmirchi kam\b/g, 'less spicy')
    .replace(/(?:₹|rs\.?\s*)?(\d+)\s*(?:rupees?|rs\.?)?\s*ke andar\b/g, 'within $1')
  const swap = /\b(swap|replace|instead|less spicy|milder|kam teekha)\b/.test(t)
  const quantity = /\b(make (it|that)|change .* to|quantity)\b/.test(t)
  const remove = /\b(remove|delete|hatao)\b/.test(t)
  const count =
    t.match(
      /\b(?:make (?:it|that)|for|(?<!up )to|quantity|order|add|get me|send)\s+(\d+|one|two|three|four|five|ten|ek|do|teen)\b(?!\s*(?:min|rs|rupee))/,
    ) ?? t.match(/^(?:please )?(\d+|one|two|three|four|five|ten|ek|do|teen)\b/)
  const max =
    t.match(
      /(?:under|below|within|up to|budget(?: of)?|max(?:imum)?|less than)\s*(?:rs\.?|inr|₹)?\s*(\d+)\b(?!\s*min)/,
    ) ?? t.match(/(\d+)\s*(?:rupees?|rs\.?|₹)?\s*(?:ke )?andar/)
  const eta = t.match(/(\d+)\s*(?:minutes?|mins?)\b/)
  const exclude = /\b(no|without|avoid|allerg\w*|free|bina|nahi|exclude)\b/.test(t)
    ? allergens.filter((a) => allergyWords[a].test(t))
    : []
  const clean = t.replace(
    /(?:no|without|avoid|allergic to|bina|exclude)\s+(?:tree[ _-]?)?\w+|(?:egg|gluten|soy|dairy)[- ]free/g,
    '',
  )
  const target = dishes.find((d) => clean.includes(d))
  const request = swap ? (clean.split(/\b(?:for|with|to)\b/)[1] ?? '') : clean
  const named = t.match(/\b(?:from|at)\s+([a-z ']+?\s+\d{1,3})\b/)?.[1]
  const query = named ?? dishes.find((d) => new RegExp('(?:^|\\b)' + d + 's?\\b').test(request))
  const cuisine = cuisines.find((c) => request.includes(c))
  const diet = /\bjain\b/.test(t)
    ? 'jain'
    : /\beggetarian\b/.test(t)
      ? 'eggetarian'
      : /\b(veg|vegetarian|shakahari)\b/.test(t)
        ? 'veg'
        : undefined
  const mild = /\b(mild|less spicy|not spicy|kam teekha|light)\b/.test(t)
  const spicy = !mild && /\b(spicy|teekha|teekhi|tikha|hot)\b/.test(t)
  const specific =
    query ||
    cuisine ||
    spicy ||
    mild ||
    max ||
    eta ||
    diet ||
    exclude.length ||
    /\b(lunch|dinner|breakfast|khana|meal|food|surprise me)\b/.test(t)
  const browse = /\b(show|suggest|options|what|list|recommend me|find)\b/.test(t)
  return planSchema.parse({
    action: remove
      ? 'remove'
      : swap
        ? 'swap'
        : quantity
          ? 'quantity'
          : !specific
            ? 'clarify'
            : browse
              ? 'suggest'
              : 'find',
    target: swap || quantity || remove ? target : undefined,
    query,
    cuisine,
    diet,
    quantity: count ? (numbers[count[1]] ?? Number(count[1])) : undefined,
    maxTotal: max ? Number(max[1]) - Number(/under|below|less than/.test(max[0])) : undefined,
    maxMinutes: eta ? Number(eta[1]) : undefined,
    minSpice: spicy ? 3 : undefined,
    maxSpice: mild && !swap ? 2 : undefined,
    exclude,
  })
}
export class LocalPlanner implements Planner {
  async plan(text: string) {
    return { plan: parseLocal(text), usage: { planner: 'local', input: 0, output: 0 } }
  }
}
