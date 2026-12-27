import { z } from 'zod'

export const cities = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'] as const
export const allergens = ['dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut'] as const
export const diets = ['veg', 'eggetarian', 'jain', 'nonveg'] as const
export const cuisines = [
  'South Indian',
  'North Indian',
  'Chinese',
  'Biryani',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
] as const
export const statuses = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const
const diet = z.enum(diets)
const allergen = z.enum(allergens)
const money = z.int().positive().max(100000)
const spice = z.int().min(0).max(5)
const city = z.enum(cities)
const rid = z.string().regex(/^R\d{3}$/)
const did = z.string().regex(/^D\d{4}$/)
export const profileSchema = z.strictObject({
  nickname: z.string().trim().max(24).optional(),
  favourite_cuisine: z.enum(cuisines).optional(),
  preferred_spice: spice.optional(),
  use_history: z.boolean().optional(),
  city,
  diet,
  allergens: z.array(allergen).default([]),
  budget: money.default(2000),
  address: z.string().trim().min(2).max(180).default('City centre'),
  location: z
    .strictObject({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
    .optional(),
})
export const loginSchema = z.strictObject({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(10).max(128),
})
export const signupSchema = loginSchema.extend({ profile: profileSchema })
// Deliberate allowlist. Raw descriptions have no path into the database or a prompt.
export const restaurantSchema = z.object({
  id: rid,
  name: z.string(),
  city,
  cuisine: z.string(),
  rating: z.number(),
  lat: z.number(),
  lng: z.number(),
  price_band: z.int(),
  is_open: z.boolean(),
  open_hours: z.string(),
})
export const dishSchema = z.object({
  id: did,
  restaurant_id: rid,
  name: z.string(),
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: z.boolean(),
  allergens: z.array(allergen),
  spice_level: spice,
  price: money,
  prep_minutes: z.int(),
  rating: z.number(),
})
const item = dishSchema.extend({ eta_minutes: z.int() })
const line = item.extend({ quantity: z.int().positive() })
const cart = z.object({
  restaurant: restaurantSchema.nullable(),
  items: z.array(line),
  total: z.int(),
  eta_minutes: z.int(),
  revision: z.int(),
  address: z.string(),
  city,
})
const preview = cart.extend({
  confirmation_id: z.string(),
  expires_at: z.number(),
  requires_second_confirmation: z.boolean(),
})
const order = cart.extend({
  order_id: z.uuid(),
  placed_at: z.number(),
  status: z.enum([...statuses, 'CANCELLED']),
})
const search = z.strictObject({
  personalized: z
    .boolean()
    .optional()
    .describe('Rank eligible options by mealtime in India, saved tastes and recent orders.'),
  query: z.string().trim().max(100).optional().describe('Dish or restaurant name'),
  cuisine: z.string().trim().max(60).optional(),
  veg: z.boolean().optional(),
  diet: diet.optional(),
  exclude_allergens: z.array(allergen).optional(),
  min_rating: z.number().min(0).max(5).optional().describe('Restaurant rating'),
  max_price: money.optional(),
  max_eta_minutes: z.int().positive().max(1440).optional(),
  min_spice: spice.optional(),
  max_spice: spice.optional(),
  restaurant_id: rid.optional(),
  exclude_dish: did.optional(),
})
const edit = z.strictObject({
  dish_id: did,
  quantity: z.int().min(0).max(50).default(1),
  mode: z.enum(['add', 'set', 'swap']).default('add'),
  replace_dish_id: did.optional(),
  expected_revision: z.int().nonnegative().optional(),
  max_total: money.optional().describe('Optional stricter total in rupees'),
  exclude_allergens: z.array(allergen).optional(),
  diet: diet.optional(),
})
const orderId = z.strictObject({ order_id: z.uuid().optional().describe('Defaults to latest order') })
export const tools = {
  search_restaurants: {
    description:
      'Find open restaurants in your city, with their best matching dish. Filters only narrow your profile.',
    input: search,
    output: z.object({
      meal: z.string().optional(),
      restaurants: z.array(
        restaurantSchema.extend({ match: item, reasons: z.array(z.string()).optional() }),
      ),
    }),
  },
  get_menu: {
    description: 'List compatible dishes, prices and delivery times. Check is_open before ordering.',
    input: z.strictObject({ restaurant_id: rid }),
    output: z.object({ restaurant: restaurantSchema, dishes: z.array(item) }),
  },
  add_to_cart: {
    description:
      'Add a dish. Use set with absolute quantity (0 removes), or swap with replace_dish_id. Any edit invalidates previews.',
    input: edit,
    output: cart,
  },
  view_cart: {
    description: 'Read your current cart and revision.',
    input: z.strictObject({}),
    output: cart,
  },
  preview_order: {
    description:
      'Show this exact summary to the user. Ask for explicit consent before calling place_order. Expires in five minutes.',
    input: z.strictObject({}),
    output: preview,
  },
  place_order: {
    description:
      'After explicit consent only. Above 2000 INR the first call returns a new preview. Ask again before using its new id.',
    input: z.strictObject({ confirmation_id: z.string().min(32).max(128) }),
    output: z.object({ order: order.nullable(), second_preview: preview.nullable() }),
  },
  track_order: { description: 'Read your order status.', input: orderId, output: order },
  cancel_order: {
    description: 'Cancel your order before preparation, only on user request.',
    input: orderId,
    output: order,
  },
} as const

export type Profile = z.output<typeof profileSchema>
export type Restaurant = z.output<typeof restaurantSchema>
export type Dish = z.output<typeof dishSchema>
export type Cart = z.output<typeof cart>
export type Preview = z.output<typeof preview>
export type Order = z.output<typeof order>
export type Search = z.output<typeof search>
export type Edit = z.output<typeof edit>
export type Tool = keyof typeof tools
export type Input<T extends Tool> = z.input<(typeof tools)[T]['input']>
export type Output<T extends Tool> = z.output<(typeof tools)[T]['output']>
export type User = { id: string; profile: Profile }
export type Outcome =
  | 'preview'
  | 'confirm_again'
  | 'ordered'
  | 'clarify'
  | 'unavailable'
  | 'refused'
  | 'cart'
  | 'tracked'
  | 'cancelled'
  | 'error'
  | 'suggestions'
export type Usage = { planner: string; input: number; output: number }
export type PickCard = {
  dish_id: string
  quantity: number
  name: string
  restaurant: string
  price: number
  minutes: number
  spice: number
  reasons: string[]
}
export type Reply = { text: string; outcome: Outcome; cart?: Cart; order?: Order; picks?: PickCard[] }
export type ChatEvent =
  | { type: 'tool'; tool: Tool; ok: boolean; ms: number }
  | { type: 'text'; text: string }
  | {
      type: 'done'
      reply: Reply
      usage: Usage
      fallback?: { name: string; status?: number; detail?: string }
    }
