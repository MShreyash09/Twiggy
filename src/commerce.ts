import { tools, type Output, type Tool, type User } from './contracts.ts'
import type { Catalog } from './domain/catalog.ts'
import type { Checkout } from './domain/checkout.ts'

// Both transports share the same validation, authorization context and business operations.
export function operations(catalog: Catalog, checkout: Checkout) {
  return {
    search_restaurants: async (u, a) => {
      const query = tools.search_restaurants.input.parse(a)
      return catalog.search(u, query, query.personalized ? await checkout.limits(u) : undefined)
    },
    get_menu: async (u, a) => catalog.menu(u.profile, tools.get_menu.input.parse(a).restaurant_id),
    view_cart: async (u) => checkout.view(u),
    add_to_cart: async (u, a) => checkout.edit(u, tools.add_to_cart.input.parse(a)),
    preview_order: async (u) => checkout.preview(u),
    place_order: async (u, a) => checkout.place(u, tools.place_order.input.parse(a).confirmation_id),
    track_order: async (u, a) => checkout.track(u, tools.track_order.input.parse(a).order_id),
    cancel_order: async (u, a) => checkout.cancel(u, tools.cancel_order.input.parse(a).order_id),
  } satisfies { [K in Tool]: (user: User, args: unknown) => Promise<Output<K>> }
}
export type Operations = ReturnType<typeof operations>
