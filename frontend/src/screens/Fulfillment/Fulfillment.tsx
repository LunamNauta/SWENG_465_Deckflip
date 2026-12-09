// Fulfillment screen: shipping label and delisting status for a sold order (placeholder data for now)
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';
import { Notice } from '../../components/Feedback';

export function Fulfillment() {
  const { toast } = useUi();

  return (
    <>
      <PageHeader
        title="Fulfillment & shipping"
        subtitle="Print a shipping label for a sold card, and take it down from the other marketplaces it was listed on."
      />
      {/* Everything below is sample data. Say so up front, so it's seen as planned work, not a feature that doesn't work */}
      <Notice tone="warning" title="Preview: sample data">
        This screen shows sample data. Live shipping rates from USPS, UPS and FedEx, plus nearby drop-off locations, are coming next.
      </Notice>
      <div className="ship">
        <section className="panel">
          <h2>Active shipment verification</h2>
          <div className="identity thumb">
            <img src="/assets/card-luffy.png" alt="" />
            <div><strong>Monkey.D.Luffy ST-21</strong><span>Order Reference: #39204-TCG</span></div>
          </div>
          <div className="audit">
            <div className="audit-top">Automatic delisting audit <span>Sample</span></div>
            <p>To prevent double-selling, this inventory item has been successfully delisted from other connected marketplaces within 60 seconds.</p>
            <div className="network"><span>eBay Marketplace</span><span className="pill pill-green">Delisted (12s ago)</span></div>
            <div className="network"><span>Depop Stores</span><span className="pill pill-green">Delisted (14s ago)</span></div>
            <div className="network"><span>CardMarket EU</span><span className="pill pill-green">Delisted (18s ago)</span></div>
          </div>
        </section>
        <section className="panel">
          <h2 className="lg">Fulfillment label preparation</h2>
          <div className="field">
            <span className="field-label">Buyer shipping address</span>
            <div className="address">
              <strong>Sarah Connor</strong>
              <span>100 Main Street, Suite 400</span>
              <span>San Francisco, CA 94105, United States</span>
            </div>
          </div>
          <div className="row-2">
            <div className="field">
              <label htmlFor="ship-carrier">Carrier service</label>
              <span className="select-wrap">
                <select id="ship-carrier" defaultValue="USPS Ground Advantage">
                  <option>USPS Ground Advantage</option>
                  <option>UPS Ground</option>
                </select>
              </span>
            </div>
            <div className="field">
              <label htmlFor="ship-package">Package type</label>
              <span className="select-wrap">
                <select id="ship-package" defaultValue="Bubble Mailer (3 oz weight)">
                  <option>Bubble Mailer (3 oz weight)</option>
                  <option>Small box</option>
                </select>
              </span>
            </div>
          </div>
          <div className="field">
            <label htmlFor="ship-insurance">Declared insurance coverage</label>
            <span className="select-wrap">
              <select id="ship-insurance" defaultValue="Full coverage value ($3,180.00 declared value protection)">
                <option>Full coverage value ($3,180.00 declared value protection)</option>
                <option>No extra insurance</option>
              </select>
            </span>
          </div>
          <div className="form-actions">
            <button className="btn btn-lg" type="button" onClick={() => toast('Invoice pack-slip sent to the printer.')}>Print invoice pack-slip</button>
            <button className="btn btn-primary btn-lg grow" type="button" onClick={() => toast('Shipping form generated for #39204-TCG.')}>Generate shipping form</button>
          </div>
        </section>
      </div>
    </>
  );
}
