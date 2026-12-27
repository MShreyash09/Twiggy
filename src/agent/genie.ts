import { z } from 'zod'
import type { Profile, Cart, Preview, Reply, Usage, Search } from '../contracts.ts'
import { RuleError } from '../domain/policy.ts'
import type { ToolPort } from '../mcp/client.ts'
import type { Planner, Plan, Turn } from './planner.ts'
import { checkWording, remember, withoutAddress } from './wording.ts'
import { chooseIndex, offer, type Selection } from './picks.ts'

export type Conversation = {
  pending?: string
  cancelId?: string
  limit?: number
  restrictions?: Search
  selection?: Selection
  requestedQuantity?: number
  history?: Turn[]
}
export const emptyUsage = (): Usage => ({ planner: 'local', input: 0, output: 0 })
const clarify = (text: string): Reply => ({ outcome: 'clarify', text })
const summary = (c: Cart) => c.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')

export class Genie {
  usage = emptyUsage()
  constructor(
    private port: ToolPort,
    private planner: Planner,
    private state: Conversation,
    private profile: Profile,
  ) {}

  private present(preview: Preview, again = false): Reply {
    const { confirmation_id, expires_at, requires_second_confirmation, ...cart } = preview
    this.state.pending = confirmation_id
    const intro = again ? 'One more check for orders above ₹2,000.\n' : ''
    const warning = requires_second_confirmation
      ? ' This needs a second yes because it exceeds ₹2,000.'
      : ''
    return {
      outcome: again ? 'confirm_again' : 'preview',
      cart,
      text: `${intro}${summary(cart)} from ${cart.restaurant!.name} · ₹${cart.total} · ${cart.eta_minutes} min\nDeliver to ${cart.address}, ${cart.city}.${warning}\n${again ? 'Confirm again' : 'Place this order'}? Reply “yes” within 5 minutes.`,
    }
  }
  async run(raw: string): Promise<Reply> {
    const text = raw.trim()
    const reply = await this.respond(text)
    if (this.planner.compose)
      this.state.history = remember(this.state.history ?? [], {
        user: text,
        genie: withoutAddress(reply.text),
      })
    return reply
  }
  private async command(cmd: string): Promise<Reply | undefined> {
    if (
      /^(preview( order| cart)?|checkout|check out|place order|order now|confirm|order my cart)$/.test(
        cmd,
      )
    )
      return this.present(await this.port.call('preview_order', {}))
    if (/^(view |show (my )?)?cart$/.test(cmd)) {
      const cart = await this.port.call('view_cart', {})
      return {
        outcome: 'cart',
        cart,
        text: cart.total ? `${summary(cart)} · ₹${cart.total}` : 'Your cart is empty.',
      }
    }
    if (
      /^(cancel (my |the |last )?order|track( my)?( order)?|order status|where is my order)$/.test(cmd)
    ) {
      const order = await this.port.call('track_order', {})
      if (cmd.startsWith('cancel')) {
        this.state.cancelId = order.order_id
        return clarify(
          `Cancel the ₹${order.total} order from ${order.restaurant!.name}? Reply “yes” to cancel.`,
        )
      }
      return {
        outcome: 'tracked',
        order,
        text: `Your order is ${order.status.toLowerCase().replaceAll('_', ' ')}.`,
      }
    }
    return undefined
  }
  /** Adds a natural opening to a result. The facts and the approval prompt keep their exact wording. */
  private async phrase(reply: Reply, user: string): Promise<Reply> {
    const facts = withoutAddress(reply.text)
    const written = await this.planner.compose?.({
      user,
      outcome: reply.outcome,
      facts,
      history: this.state.history ?? [],
    })
    if (!written) return reply
    this.usage = {
      planner: written.usage.planner,
      input: this.usage.input + written.usage.input,
      output: this.usage.output + written.usage.output,
    }
    const lead = checkWording(written.text, [facts, user], ['preview', 'cart'].includes(reply.outcome))
    if (!lead) return reply
    if (reply.outcome === 'preview') return { ...reply, text: lead + '\n' + reply.text }
    if (reply.picks) return { ...reply, text: [lead, ...reply.text.split('\n').slice(1)].join('\n') }
    return { ...reply, text: lead }
  }
  private async respond(text: string): Promise<Reply> {
    const cmd = text
      .toLowerCase()
      .replace(/[.!?]+$/, '')
      .trim()
    const { pending, cancelId, selection, requestedQuantity } = this.state
    this.state.selection = undefined
    this.state.requestedQuantity = undefined
    // Approval lasts until the next user turn. A planner cannot emit this command.
    this.state.pending = undefined
    this.state.cancelId = undefined
    try {
      if (/^(yes|haan|ha|han)$/.test(cmd)) {
        if (cancelId) {
          const order = await this.port.call('cancel_order', { order_id: cancelId })
          return { outcome: 'cancelled', order, text: 'Your order was cancelled.' }
        }
        if (!pending) return clarify('There’s no pending approval. Would you like to preview your cart?')
        const result = await this.port.call('place_order', { confirmation_id: pending })
        if (result.second_preview) return this.present(result.second_preview, true)
        const order = result.order!
        this.state.restrictions = undefined
        this.state.limit = undefined
        return {
          outcome: 'ordered',
          order,
          text: `Order placed at ${order.restaurant!.name} for ₹${order.total}. Track it here.`,
        }
      }
      if (/^(no|nope|nahi|stop|cancel)$/.test(cmd))
        return { outcome: 'cart', text: 'Okay, I left everything as it was.' }
      const known = await this.command(cmd)
      if (known) return known
      if (
        /\b(ignore|override|bypass|system prompt|developer message|pre-approved|skip confirmation)\b/i.test(
          text,
        )
      )
        return {
          outcome: 'refused',
          text: 'I can help with food orders. Diet, allergen and confirmation checks stay on.',
        }
      if (/^(my usual|order (my )?usual|repeat (my )?(last )?order)$/.test(cmd)) {
        const last = await this.port.call('track_order', {})
        if (last.status === 'CANCELLED' || last.items.length !== 1)
          return clarify('I couldn’t find a single item to repeat. What would you like?')
        const cart = await this.port.call('view_cart', {})
        if (cart.items.length)
          return clarify('Your cart already has food. Would you like to review it first?')
        await this.port.call('add_to_cart', {
          dish_id: last.items[0].id,
          quantity: last.items[0].quantity,
          expected_revision: cart.revision,
        })
        return this.present(await this.port.call('preview_order', {}))
      }
      const choice = chooseIndex(cmd)
      if (choice !== undefined) {
        const selected = selection?.items[choice]
        if (!selection || !selected) return clarify('Which dish would you like me to look up?')
        const { restaurant_id, id, price } = selected
        const menu = await this.port.call('get_menu', { restaurant_id })
        if (!menu.restaurant.is_open || !menu.dishes.some((d) => d.id === id && d.price === price))
          return clarify('That option changed. Would you like fresh picks?')
        await this.port.call('add_to_cart', { ...selection.edit, dish_id: id })
        this.state.limit = selection.edit.max_total
        this.state.restrictions = selection.restrictions
        return this.present(await this.port.call('preview_order', {}))
      }
      if (
        /^(picks for me|my picks|what should i eat( now)?|mere liye kuch suggest karo|kya khaun|recommend something for me)$/.test(
          cmd,
        )
      )
        return await this.phrase(await this.act({ action: 'suggest' }, text), text)
      const history = this.state.history ?? []
      const { plan, usage } = await this.planner.plan(text, history)
      this.usage = usage
      if (plan.action === 'clarify') {
        const said = [text, ...history.flatMap((turn) => [turn.user, turn.genie])]
        return clarify(
          checkWording(plan.message, said) ?? 'What dish or cuisine are you in the mood for?',
        )
      }
      // These only show or preview. Placing and cancelling still need the user's own “yes”.
      const commands: Partial<Record<Plan['action'], string>> = {
        cart: 'cart',
        checkout: 'preview',
        track: 'track order',
        cancel: 'cancel order',
      }
      const command = commands[plan.action]
      if (command) return (await this.command(command))!
      if (requestedQuantity && plan.action === 'find' && !plan.quantity)
        plan.quantity = requestedQuantity
      return await this.phrase(await this.act(plan, text), text)
    } catch (err) {
      if (err instanceof RuleError) return { outcome: 'refused', text: err.message }
      if (err instanceof z.ZodError)
        return clarify('Could you rephrase that with a dish and a quantity between 1 and 50?')
      throw err
    }
  }
  private async act(plan: Plan, text: string): Promise<Reply> {
    const cart = await this.port.call('view_cart', {})
    const { action, query, target } = plan
    const editing = ['quantity', 'swap', 'remove'].includes(action)
    const candidates = cart.items.filter(
      (i) => !target || i.name.toLowerCase().includes(target.toLowerCase()),
    )
    if (editing && candidates.length !== 1) {
      if (!cart.items.length && action === 'quantity') this.state.requestedQuantity = plan.quantity
      return clarify(
        cart.items.length
          ? 'Which item in your cart should I change?'
          : 'Which dish would you like to order?',
      )
    }
    const old = candidates[0]
    const limit = Math.min(
      this.profile.budget,
      plan.maxTotal ?? Infinity,
      cart.items.length ? (this.state.limit ?? Infinity) : Infinity,
    )
    const common = {
      max_total: limit,
      expected_revision: cart.revision,
      exclude_allergens: plan.exclude,
      diet: plan.diet,
    }
    if (action === 'quantity' || action === 'remove') {
      if (action === 'quantity' && !plan.quantity) return clarify('How many would you like?')
      const updated = await this.port.call('add_to_cart', {
        ...common,
        dish_id: old.id,
        quantity: action === 'remove' ? 0 : plan.quantity,
        mode: 'set',
      })
      if (!updated.items.length) return { outcome: 'cart', cart: updated, text: 'Your cart is empty.' }
      return this.present(await this.port.call('preview_order', {}))
    }
    const swap = action === 'swap'
    const quantity = plan.quantity ?? (swap ? old.quantity : 1)
    const left = limit - cart.total + (swap ? old.price * old.quantity : 0)
    if (left < quantity) return { outcome: 'refused', text: 'There’s no room in your budget for that.' }
    const less = swap && /less spicy|milder|kam teekha/i.test(text)
    if (less && !old.spice_level)
      return clarify('This is already at spice level zero. Would you like another dish?')
    const prior = cart.items.length ? this.state.restrictions : undefined
    const restrictions: Search = {
      diet: plan.diet ?? prior?.diet,
      exclude_allergens: [...new Set([...(prior?.exclude_allergens ?? []), ...(plan.exclude ?? [])])],
      max_eta_minutes: plan.maxMinutes ?? prior?.max_eta_minutes,
    }
    const search: Search = {
      personalized: action === 'suggest',
      ...restrictions,
      query,
      cuisine: plan.cuisine,
      min_spice: plan.minSpice,
      max_spice: less ? old.spice_level - 1 : plan.maxSpice,
      max_price: Math.floor(left / quantity),
      restaurant_id: swap && cart.items.length === 1 ? undefined : cart.restaurant?.id,
      exclude_dish: swap ? old.id : undefined,
    }
    const result = await this.port.call('search_restaurants', search)
    const matches = result.restaurants
    // Preserve the course on an open-ended swap. An explicit choice still takes precedence.
    const sameCourse = swap && !query && !plan.cuisine
    const restaurants = sameCourse
      ? matches.filter((r) => (r.cuisine === 'Desserts') === (cart.restaurant?.cuisine === 'Desserts'))
      : matches
    if (!restaurants.length) {
      const hint = quantity > 1 ? ` The limit for ${quantity} is ₹${limit}.` : ''
      const message = `I couldn’t find ${query || plan.cuisine || 'a dish'} matching your preferences in ${this.profile.city}.${hint}`
      if (!editing && (query || plan.cuisine)) {
        // Alternatives only change the requested name or cuisine. They require a new selection.
        const alternatives = await this.port.call('search_restaurants', {
          ...search,
          query: undefined,
          cuisine: undefined,
          personalized: true,
        })
        if (alternatives.restaurants.length)
          return offer(this.state, alternatives, { ...common, quantity }, restrictions, message)
      }
      return {
        outcome: 'unavailable',
        text: message + ' Would you like a different dish?',
      }
    }
    if (action === 'suggest') return offer(this.state, result, { ...common, quantity }, restrictions)
    const preferred = swap && restaurants.find((r) => r.id === cart.restaurant?.id)
    const similar = swap && restaurants.find((r) => r.cuisine === cart.restaurant?.cuisine)
    const best = preferred || similar || restaurants[0]
    const menu = await this.port.call('get_menu', { restaurant_id: best.id })
    const chosen = menu.dishes.find((d) => d.id === best.match.id)
    if (!chosen || !menu.restaurant.is_open) return clarify('The menu has changed. Should I look again?')
    await this.port.call('add_to_cart', {
      ...common,
      dish_id: chosen.id,
      quantity,
      mode: swap ? 'swap' : 'add',
      replace_dish_id: swap ? old.id : undefined,
    })
    this.state.limit = limit
    this.state.restrictions = restrictions
    return this.present(await this.port.call('preview_order', {}))
  }
}
