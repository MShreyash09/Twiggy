import React from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { Reply } from '../src/contracts.ts'

export function Picks({
  reply,
  enabled,
  send,
}: {
  reply: Reply
  enabled: boolean
  send: (s: string) => void
}) {
  const lines = reply.text.split('\n')
  return (
    <div className="picks">
      <b>{lines[0]}</b>
      {reply.picks?.map((d, i) => (
        <button
          className="pick"
          key={i}
          disabled={!enabled}
          aria-label={`Preview option ${i + 1}, ${d.name}`}
          onClick={() => send('Option ' + (i + 1))}
        >
          <span className="number">{i + 1}</span>
          <span>
            <b>{d.name}</b>
            <small>
              {d.restaurant} · {d.minutes} min · Spice {d.spice}/5
            </small>
            <small className="why">{d.reasons.join(' · ')}</small>
          </span>
          <strong>
            ₹{d.price}
            {enabled && <ArrowUpRight size={15} />}
          </strong>
        </button>
      ))}
      <small>{lines.at(-1)}</small>
    </div>
  )
}
