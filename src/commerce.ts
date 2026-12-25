import { tools, type Output, type Tool, type User } from './contracts.ts'
import type { Catalog } from './domain/catalog.ts'
import type { Checkout } from './domain/checkout.ts'

// Both transports share the same validation, authorization context and business operations.
export function operations(catalog: Catalog, checkout: Checkout) {
  return {
    search_restaurants: (u, a) => {
      const query = tools.search_restaurants.input.parse(a)
      return catalog.search(u, query, query.personalized ? checkout.limits(u) : undefined)
    },
    get_menu: (u, a) => catalog.menu(u.profile, tools.get_menu.input.parse(a).restaurant_id),
    view_cart: (u) => checkout.view(u),
    add_to_cart: (u, a) => checkout.edit(u, tools.add_to_cart.input.parse(a)),
    preview_order: (u) => checkout.preview(u),
    place_order: (u, a) => checkout.place(u, tools.place_order.input.parse(a).confirmation_id),
    track_order: (u, a) => checkout.track(u, tools.track_order.input.parse(a).order_id),
    cancel_order: (u, a) => checkout.cancel(u, tools.cancel_order.input.parse(a).order_id),
  } satisfies { [K in Tool]: (user: User, args: unknown) => Output<K> }
}
export type Operations = ReturnType<typeof operations>
