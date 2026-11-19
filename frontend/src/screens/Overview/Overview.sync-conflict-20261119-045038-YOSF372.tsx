// Overview screen: the orders feed and sales totals (placeholder data until the backend has orders)
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { money } from '../../util/formatHelpers';
import { apiRequest } from '../../api/apiHelper';

interface Order {
  id: string;
  cardName: string;
  buyerName: string;
  buyerNote: string;
  marketplace: string;
  status: 'Paid' | 'Awaiting Shipment' | 'Awaiting Verification' | 'Cancelled';
  netPayout: number;
}

// MOCK DATA: made-up orders, same as the orders rows in backend/db/init/99_mockData.sql. No orders API yet
const SEED_ORDERS: Order[] = [
  {
    id: '39204-TCG',
    cardName: 'Monkey D. Luffy Manga',
    buyerName: 'Sarah Connor',
    buyerNote: 'Verified Collector',
    marketplace: 'TCGplayer Direct',
    status: 'Paid',
    netPayout: 3180,
  },
  {
    id: '10924-EB',
    cardName: 'Black Lotus (BGS 8.5)',
    buyerName: 'Marcus Vance',
    buyerNote: 'Verified Collector',
    marketplace: 'eBay Store',
    status: 'Awaiting Shipment',
    netPayout: 22400,
  },
  {
    id: '29402-CM',
    cardName: 'Charizard ex 199/165',
    buyerName: 'Nils Probst',
    buyerNote: 'Verified Collector',
    marketplace: 'CardMarket EU',
    status: 'Awaiting Verification',
    netPayout: 184,
  },
  {
    id: '49201-DP',
    cardName: 'Arceus XY Promo',
    buyerName: 'Jessica Alba',
    buyerNote: 'Verified Collector',
    marketplace: 'Depop Social',
    status: 'Cancelled',
    netPayout: 0,
  },
];

function statusClass(status: Order['status']) {
  if (status === 'Paid') return 'pill pill-green';
  if (status === 'Cancelled') return 'pill pill-rose';
  return 'pill pill-amber';
}

export function Overview() {
  const navigate = useNavigate();
  const [orders, setOrders] = useState<Order[]>(SEED_ORDERS);

  useEffect(() => {
    let cancelled = false;
    apiRequest<Order[]>('/api/orders')
      .then((data) => {
        if (!cancelled && Array.isArray(data)) setOrders(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <PageHeader
        title="Orders Feed"
        subtitle="Track live order fulfillment requests from eBay, TCGplayer, CardMarket, and Depop."
      />
      <div className="kpi-row">
        <article className="card kpi">
          <div className="kpi-label">Active Orders <img className="kpi-dot" src="/assets/dot-active.svg" alt="" width={8} height={8} /></div>
          <strong>4 Pending</strong>
          <span>Across 4 storefronts</span>
        </article>
        <article className="card kpi">
          <div className="kpi-label">Gross Sales Value <img className="kpi-dot" src="/assets/dot-sales.svg" alt="" width={8} height={8} /></div>
          <strong>$25,791.00</strong>
          <span>+$4,821 today</span>
        </article>
        <article className="card kpi">
          <div className="kpi-label">Net Payouts Queued <img className="kpi-dot" src="/assets/dot-payouts.svg" alt="" width={8} height={8} /></div>
          <strong>$22,140.00</strong>
          <span>Last verified Fridays</span>
        </article>
      </div>
      <section className="card table-card">
        <div className="table-toolbar">
          <span style={{ color: 'var(--text)', fontSize: 14, fontWeight: 700 }}>Active orders queued</span>
          <span>Press Enter to open full order parameters</span>
        </div>
        <div className="table-head orders-grid">
          <span>CARD / ORDER ID</span><span>BUYER INFO</span><span>SOLD MARKETPLACE</span><span className="right">PRICE</span><span>ORDER STATUS</span><span className="right">NET PAYOUT</span><span className="right">ACTIONS</span>
        </div>
        {orders.map((order) => (
          <div
            key={order.id}
            className="table-row orders-grid"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === 'Enter') navigate('/fulfillment');
            }}
          >
            <div>
              <p className="cell-title">{order.cardName}</p>
              <p className="cell-sub">#{order.id}</p>
            </div>
            <div>
              <p className="cell-title" style={{ fontWeight: 400 }}>{order.buyerName}</p>
              <p className="cell-sub">{order.buyerNote}</p>
            </div>
            <span style={{ color: 'var(--muted)', fontSize: 13 }}>{order.marketplace}</span>
            <span />
            <span><span className={statusClass(order.status)}>{order.status}</span></span>
            <span className="money">{money(order.netPayout)}</span>
            <span className="end">
              <button className="btn" type="button" onClick={() => navigate('/fulfillment')}>Fulfill order</button>
            </span>
          </div>
        ))}
      </section>
    </>
  );
}
