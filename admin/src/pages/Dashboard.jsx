import React, { Suspense, lazy, useEffect, useId, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'react-toastify'
import PageHeader from '../components/PageHeader'
import EmailStatus from '../components/EmailStatus'
import { StatusBadge } from '../components/OrderParts'
import { METHODS } from '../utils/orders'
import { ArrowDownIcon, ArrowRightIcon, ArrowUpIcon, OrdersIcon, ProductsIcon, ReturnIcon, StarIcon } from '../components/Icons'
import { apiError } from '../utils/apiError'
import { adminPost } from '../utils/api'
import { money, when, shortDay, longDay, plural, orderNumber } from '../utils/format'
import { useOnOrderChange } from '../utils/live'

// Recharts is large, so it loads with the chart rather than with the whole admin
const SalesChart = lazy(() => import('../components/SalesChart'))

const PERIODS = [7, 30, 90]

// "Up 12%" against the previous period of the same length
function Change({ current, previous, days, upIsGood = true }) {
  const against = `the previous ${days} days`
  if (!previous) {
    return <p className='text-xs text-muted'>{current ? `Nothing in ${against}` : `None in ${against} either`}</p>
  }
  const percent = Math.round(((current - previous) / previous) * 100)
  if (percent === 0) return <p className='text-xs text-muted'>Same as {against}</p>
  const up = percent > 0
  const good = up === upIsGood
  const Arrow = up ? ArrowUpIcon : ArrowDownIcon
  return (
    <p className={`text-xs font-medium flex items-center gap-1 ${good ? 'text-green-800' : 'text-red-700'}`}>
      <Arrow className='w-3.5 h-3.5 shrink-0' />
      <span>{up ? 'Up' : 'Down'} {Math.abs(percent)}% <span className='font-normal text-muted'>on {against}</span></span>
    </p>
  )
}

function StatTile({ label, value, note, children }) {
  return (
    <div className='card p-5 flex flex-col gap-2'>
      <p className='label'>{label}</p>
      <p className='text-3xl font-semibold tracking-tight leading-none'>{value}</p>
      {note && <p className='text-xs text-muted'>{note}</p>}
      {children}
    </div>
  )
}

// Something waiting for the admin, linking to where it's done
function AttentionTile({ to, icon: Icon, count, label, clear }) {
  const waiting = count > 0
  return (
    <Link
      to={to}
      className={`card p-4 flex items-center gap-4 transition-colors hover:border-ink/40 ${waiting ? '' : 'bg-gray-50'}`}
    >
      <span className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${waiting ? 'bg-accent-soft text-accent' : 'bg-gray-100 text-muted'}`}>
        <Icon className='w-5 h-5' />
      </span>
      <span className='min-w-0 flex-1'>
        <span className={`block text-2xl font-semibold leading-none ${waiting ? '' : 'text-muted'}`}>{count}</span>
        <span className='block text-sm mt-1'>{waiting ? label : clear}</span>
      </span>
      <ArrowRightIcon className='w-4 h-4 text-muted shrink-0' />
    </Link>
  )
}

function Card({ title, note, action, children, className = '' }) {
  const id = useId()
  return (
    <section className={`card p-5 sm:p-6 ${className}`} aria-labelledby={id}>
      <div className='flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-5'>
        <div>
          <h2 id={id} className='font-display text-xl'>{title}</h2>
          {note && <p className='text-xs text-muted mt-0.5'>{note}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

// A name, a bar and a figure per row, the bars on one baseline. One colour: the
// rows are compared by length, not told apart by hue. stacked puts the bar under the
// name and figure, for long figures or narrow cards.
function MeterList({ rows, label, stacked = false }) {
  const largest = Math.max(...rows.map((row) => row.value), 1)
  if (stacked) {
    return (
      <ul className='flex flex-col gap-4 text-sm' aria-label={label}>
        {rows.map((row) => (
          <li key={row.key}>
            <p className='flex items-baseline justify-between gap-3'>
              <span className='truncate'>{row.name}</span>
              <span className='tabular-nums text-gray-700 shrink-0'>{row.figure}</span>
            </p>
            <span className='mt-1.5 block h-2 rounded-full bg-accent-soft overflow-hidden' aria-hidden='true'>
              <span className='block h-full rounded-full bg-accent' style={{ width: `${Math.max((row.value / largest) * 100, row.value ? 2 : 0)}%` }} />
            </span>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <ul className='flex flex-col gap-3 text-sm' aria-label={label}>
      {rows.map((row) => (
        <li key={row.key} className='grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[9rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5'>
          <span className='truncate'>{row.name}</span>
          <span className='col-span-2 sm:col-span-1 row-start-2 sm:row-start-auto h-2 rounded-full bg-accent-soft overflow-hidden' aria-hidden='true'>
            <span className='block h-full rounded-full bg-accent' style={{ width: `${Math.max((row.value / largest) * 100, row.value ? 2 : 0)}%` }} />
          </span>
          <span className='text-right tabular-nums text-gray-700 col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto'>{row.figure}</span>
        </li>
      ))}
    </ul>
  )
}

function SalesCard({ stats, days }) {
  const [showTable, setShowTable] = useState(false)
  const best = stats.daily.reduce((top, row) => (row.sales > (top?.sales ?? 0) ? row : top), null)
  return (
    <Card
      title='Sales by day'
      note='Orders that went ahead: not cancelled, returned or left unpaid'
      action={
        <button type='button' onClick={() => setShowTable((shown) => !shown)} className='btn btn-ghost btn-sm' aria-expanded={showTable}>
          {showTable ? 'Show chart' : 'Show as table'}
        </button>
      }
    >
      {best ? (
        <p className='text-sm text-muted -mt-2 mb-4'>
          Best day: <span className='text-ink font-medium'>{longDay(best.date)}</span>, {money(best.sales)} from {plural(best.orders, 'order')}
        </p>
      ) : (
        <p className='text-sm text-muted -mt-2 mb-4'>No sales in the last {days} days yet.</p>
      )}
      {showTable ? (
        // Focusable, so the table can be scrolled with the keyboard
        <div className='max-h-80 overflow-y-auto rounded-xl border border-line' tabIndex={0} role='region' aria-label={`Sales by day, last ${days} days`}>
          <table className='w-full text-sm'>
            <caption className='sr-only'>Sales by day, last {days} days</caption>
            <thead className='bg-gray-50 text-xs text-muted sticky top-0'>
              <tr>
                <th scope='col' className='text-left font-semibold px-4 py-2'>Day</th>
                <th scope='col' className='text-right font-semibold px-4 py-2'>Orders</th>
                <th scope='col' className='text-right font-semibold px-4 py-2'>Sales</th>
              </tr>
            </thead>
            <tbody className='divide-y divide-line tabular-nums'>
              {[...stats.daily].reverse().map((row) => (
                <tr key={row.date}>
                  <th scope='row' className='text-left font-normal px-4 py-2'>{longDay(row.date)}</th>
                  <td className='text-right px-4 py-2'>{row.orders}</td>
                  <td className='text-right px-4 py-2'>{money(row.sales)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <figure aria-label={`Chart of sales by day, ${shortDay(stats.from)} to ${shortDay(stats.to)}. The same figures are in the table view.`}>
          <Suspense fallback={<div className='h-64 sm:h-72' />}>
            <SalesChart daily={stats.daily} />
          </Suspense>
        </figure>
      )}
    </Card>
  )
}

const Dashboard = ({ token }) => {
  const [params, setParams] = useSearchParams()
  const days = PERIODS.includes(Number(params.get('days'))) ? Number(params.get('days')) : 30
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  // Bumped when an order changes, to refetch; the period already on screen updates in place
  const [tick, setTick] = useState(0)
  const shown = useRef(null)
  useOnOrderChange(() => setTick((value) => value + 1))

  useEffect(() => {
    let current = true
    const quiet = shown.current === days
    if (!quiet) setLoading(true)
    adminPost('/api/admin/stats', { days }, token)
      .then((data) => {
        if (!current) return
        if (data.success) {
          setStats(data.stats)
          shown.current = days
        } else if (!quiet) toast.error(data.message)
      })
      .catch((error) => current && !quiet && toast.error(apiError(error)))
      .finally(() => current && setLoading(false))
    return () => { current = false }
  }, [token, days, tick])

  const choose = (value) => setParams(value === 30 ? {} : { days: String(value) })

  const totals = stats?.totals
  const previous = stats?.previous
  const statusTotal = stats?.statuses.reduce((sum, row) => sum + row.count, 0) ?? 0
  const methodTotal = stats?.methods.reduce((sum, row) => sum + row.orders, 0) ?? 0

  return (
    <div>
      <PageHeader title='Dashboard' note={stats ? `${shortDay(stats.from)} to ${shortDay(stats.to)} · store time (India)` : 'Loading…'}>
        <div className='inline-flex rounded-full border border-gray-300 bg-white p-1' role='group' aria-label='Period'>
          {PERIODS.map((value) => (
            <button
              key={value}
              type='button'
              aria-pressed={days === value}
              onClick={() => choose(value)}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium cursor-pointer transition-colors ${days === value ? 'bg-ink text-paper' : 'text-gray-600 hover:text-ink'}`}
            >
              {value} days
            </button>
          ))}
        </div>
      </PageHeader>

      {!stats && <p className='py-16 text-center text-muted'>Loading the numbers…</p>}

      {stats && (
        // While another period loads, the current numbers stay, faded
        <div className={`flex flex-col gap-6 transition-opacity ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
          <EmailStatus token={token} />

          <section aria-labelledby='now-title'>
            <h2 id='now-title' className='eyebrow mb-3'>Waiting for you</h2>
            <div className='grid gap-3 sm:grid-cols-2 xl:grid-cols-4'>
              <AttentionTile to='/orders?view=toship' icon={OrdersIcon} count={stats.attention.toShip} label={`${stats.attention.toShip === 1 ? 'Order' : 'Orders'} to pack and send`} clear='Nothing to send' />
              <AttentionTile to='/returns' icon={ReturnIcon} count={stats.attention.returns} label={`${stats.attention.returns === 1 ? 'Return' : 'Returns'} to decide`} clear='No returns waiting' />
              <AttentionTile to='/returns' icon={ReturnIcon} count={stats.attention.refunds} label={`${stats.attention.refunds === 1 ? 'Refund' : 'Refunds'} to sort out`} clear='No refunds stuck' />
              <AttentionTile to='/list' icon={ProductsIcon} count={stats.stock.low} label={`${stats.stock.low === 1 ? 'Product' : 'Products'} running low`} clear='Stock looks fine' />
            </div>
          </section>

          <section aria-labelledby='period-title'>
            <h2 id='period-title' className='eyebrow mb-3'>Last {days} days</h2>
            <div className='grid gap-3 sm:grid-cols-2 xl:grid-cols-4'>
              <StatTile label='Sales' value={money(totals.sales)}>
                <Change current={totals.sales} previous={previous.sales} days={days} />
              </StatTile>
              <StatTile label='Orders' value={totals.orders.toLocaleString('en-IN')} note={plural(totals.items, 'item') + ' sold'}>
                <Change current={totals.orders} previous={previous.orders} days={days} />
              </StatTile>
              <StatTile label='Average order' value={money(Math.round(totals.average))}>
                <Change current={totals.average} previous={previous.average} days={days} />
              </StatTile>
              <StatTile label='New customers' value={stats.customers.new.toLocaleString('en-IN')} note='Accounts created'>
                <Change current={stats.customers.new} previous={stats.customers.previous} days={days} />
              </StatTile>
            </div>
          </section>

          <SalesCard stats={stats} days={days} />

          <div className='grid gap-6 lg:grid-cols-5'>
            <Card title='Best sellers' note='By pieces sold' className='lg:col-span-3'>
              {stats.topProducts.length === 0 ? (
                <p className='text-sm text-muted'>Nothing sold in these {days} days yet.</p>
              ) : (
                <ol className='flex flex-col gap-4'>
                  {stats.topProducts.map((product, index) => {
                    const most = stats.topProducts[0].units
                    return (
                      <li key={product.productId} className='grid grid-cols-[1.25rem_2.75rem_minmax(0,1fr)] items-center gap-3 text-sm'>
                        <span className='text-muted tabular-nums text-right'>{index + 1}</span>
                        {product.image ? (
                          <img src={product.image} alt='' className='w-11 aspect-4/5 object-cover rounded-lg bg-gray-100' />
                        ) : (
                          <span className='w-11 aspect-4/5 rounded-lg bg-gray-100' />
                        )}
                        <div className='min-w-0'>
                          <p className='flex items-baseline justify-between gap-3'>
                            <span className='font-medium truncate'>{product.name}</span>
                            <span className='text-gray-700 tabular-nums shrink-0'>{product.units} sold</span>
                          </p>
                          <span className='mt-1.5 block h-2 rounded-full bg-accent-soft overflow-hidden' aria-hidden='true'>
                            <span className='block h-full rounded-full bg-accent' style={{ width: `${(product.units / most) * 100}%` }} />
                          </span>
                          <p className='text-xs text-muted mt-1'>{money(product.sales)} of sales</p>
                        </div>
                      </li>
                    )
                  })}
                </ol>
              )}
            </Card>

            <Card title='Orders by status' note={`All ${plural(statusTotal, 'order')} placed in these days`} className='lg:col-span-2'>
              {statusTotal === 0 ? (
                <p className='text-sm text-muted'>No orders placed in these {days} days.</p>
              ) : (
                <MeterList
                  label='Orders by status'
                  rows={stats.statuses.map((row) => ({ key: row.status, name: row.status, value: row.count, figure: row.count }))}
                />
              )}
            </Card>
          </div>

          <div className='grid gap-6 md:grid-cols-2 xl:grid-cols-3'>
            <Card title='How customers paid' note='Orders that went ahead'>
              {methodTotal === 0 ? (
                <p className='text-sm text-muted'>No paid or cash on delivery orders yet.</p>
              ) : (
                <MeterList
                  stacked
                  label='Orders by payment method'
                  rows={stats.methods.map((row) => ({
                    key: row.method,
                    name: METHODS[row.method] || row.method,
                    value: row.orders,
                    figure: `${Math.round((row.orders / methodTotal) * 100)}% · ${money(row.sales)}`,
                  }))}
                />
              )}
            </Card>

            <Card title='Discount codes' action={<Link to='/coupons' className='link text-sm'>Codes</Link>}>
              {stats.coupons.orders === 0 ? (
                <p className='text-sm text-muted'>No orders used a code in these {days} days.</p>
              ) : (
                <>
                  <p className='text-sm text-gray-700 mb-4'>
                    <span className='text-2xl font-semibold text-ink'>{money(stats.coupons.discount)}</span> off across {plural(stats.coupons.orders, 'order')}
                  </p>
                  <ul className='flex flex-col divide-y divide-line text-sm'>
                    {stats.coupons.codes.map((code) => (
                      <li key={code.code} className='flex items-center justify-between gap-3 py-2'>
                        <span className='font-semibold tracking-wide'>{code.code}</span>
                        <span className='text-muted tabular-nums'>{plural(code.orders, 'order')} · {money(code.discount)} off</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Card>

            <Card title='Reviews' action={<Link to='/reviews' className='link text-sm'>All reviews</Link>} className='md:col-span-2 xl:col-span-1'>
              {stats.reviews.count === 0 ? (
                <p className='text-sm text-muted'>No new reviews in these {days} days.</p>
              ) : (
                <div className='flex flex-col gap-3'>
                  <p className='flex items-end gap-3'>
                    <span className='text-3xl font-semibold leading-none'>{stats.reviews.average.toFixed(1)}</span>
                    <span className='text-sm text-muted pb-0.5 flex items-center gap-1'>
                      <StarIcon className='w-4 h-4 text-accent fill-current' /> average from {plural(stats.reviews.count, 'new review')}
                    </span>
                  </p>
                  {stats.reviews.low > 0 ? (
                    <Link to='/reviews?show=low' className='text-sm link self-start'>
                      Read the {plural(stats.reviews.low, 'low rating')} (1 or 2 stars)
                    </Link>
                  ) : (
                    <p className='text-sm text-muted'>No 1 or 2 star reviews.</p>
                  )}
                </div>
              )}
            </Card>
          </div>

          <div className='grid gap-6 lg:grid-cols-5'>
            <Card title='Latest orders' action={<Link to='/orders' className='link text-sm'>All orders</Link>} className='lg:col-span-3'>
              {stats.recentOrders.length === 0 ? (
                <p className='text-sm text-muted'>No orders yet.</p>
              ) : (
                <ul className='flex flex-col divide-y divide-line text-sm -my-2'>
                  {stats.recentOrders.map((order) => (
                    <li key={order._id} className='grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 py-2.5'>
                      <p className='min-w-0 truncate'>
                        <span className='font-semibold'>#{orderNumber(order)}</span> <span className='text-gray-700'>{order.customer}</span>
                      </p>
                      <p className='font-semibold tabular-nums text-right'>{money(order.amount)}</p>
                      <p className='text-xs text-muted'>{when(order.date)} · {plural(order.items, 'item')}</p>
                      <p className='text-right'><StatusBadge status={order.status} /></p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title='Running low' note={`5 or fewer left in a size · ${stats.stock.soldOut} with a size sold out`} className='lg:col-span-2'>
              {stats.stock.products.length === 0 ? (
                <p className='text-sm text-muted'>Every size has more than 5 left.</p>
              ) : (
                <ul className='flex flex-col gap-3 text-sm'>
                  {stats.stock.products.map((product) => (
                    <li key={product._id} className='flex items-center gap-3'>
                      {product.image ? (
                        <img src={product.image} alt='' className='w-10 aspect-4/5 object-cover rounded-lg bg-gray-100 shrink-0' />
                      ) : (
                        <span className='w-10 aspect-4/5 rounded-lg bg-gray-100 shrink-0' />
                      )}
                      <div className='min-w-0 flex-1'>
                        <Link to={`/edit/${product._id}`} className='font-medium hover:underline underline-offset-4 line-clamp-1'>{product.name}</Link>
                        <p className='flex flex-wrap gap-1 mt-1'>
                          {product.sizes.map((entry) => (
                            <span key={entry.size} className={`pill ${entry.stock === 0 ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>
                              {entry.size} {entry.stock === 0 ? 'sold out' : `${entry.stock} left`}
                            </span>
                          ))}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {stats.stock.low > stats.stock.products.length && (
                <Link to='/list' className='link text-sm inline-block mt-4'>See all {stats.stock.low} in Products</Link>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  )
}

export default Dashboard
