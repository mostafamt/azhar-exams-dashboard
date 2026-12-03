import { Link } from 'react-router'

// A row of big numbers. Each tile: { label, value, to?, hint? }; `to` is an in-app link or #anchor.
export function StatTiles({ tiles }) {
  return (
    <ul className="stat-tiles">
      {tiles.map(({ label, value, to, hint }) => {
        const body = (
          <>
            <span className="stat-value">{value ?? '—'}</span>
            <span className="stat-label">{label}</span>
            {hint && <span className="stat-hint">{hint}</span>}
          </>
        )
        return (
          <li key={label}>
            {!to ? (
              <div className="stat-tile">{body}</div>
            ) : to.startsWith('#') ? (
              <a className="stat-tile" href={to}>
                {body}
              </a>
            ) : (
              <Link className="stat-tile" to={to}>
                {body}
              </Link>
            )}
          </li>
        )
      })}
    </ul>
  )
}
