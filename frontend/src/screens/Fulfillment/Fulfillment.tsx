// Fulfillment screen: shipping label and delisting status for a sold order (placeholder data for now)
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';

export function Fulfillment() {
  const { toast } = useUi();

  return (
    <>
      <PageHeader
        title="Fulfillment & Shipping"
        subtitle="Generate physical packaging labels and trigger instant worldwide inventory auto-delisting."
      />
      {/* Everything below is sample data. Say so up front, so it's seen as planned work, not a feature that doesn't work */}
      <div className="preview-banner">
        <span className="pill pill-amber">Preview</span>
        <p>This screen shows sample data. Live shipping rates from USPS, UPS and FedEx, plus nearby drop-off locations, are coming next.</p>
      </div>
      <div className="ship">
        <section className="panel">
          <h2>Active Shipment Verification</h2>
          <div className="identity thumb">
            <img src="/assets/card-luffy.png" alt="" />
            <div><strong>Monkey.D.Luffy ST-21</strong><span>Order Reference: #39204-TCG</span></div>
          </div>
          <div className="audit">
            <div className="audit-top">AUTOMATIC DELISTING AUDIT <span>LIVE SECURE</span></div>
            <p>To prevent double-selling, this inventory item has been successfully delisted from other connected marketplaces within 60 seconds.</p>
            <div className="network"><span>eBay Marketplace</span><span className="pill pill-green">Delisted (12s ago)</span></div>
            <div className="network"><span>Depop Stores</span><span className="pill pill-green">Delisted (14s ago)</span></div>
            <div className="network"><span>CardMarket EU</span><span className="pill pill-green">Delisted (18s ago)</span></div>
          </div>
        </section>
        <section className="panel">
          <h2 className="lg">Fulfillment label preparation</h2>
          <div className="field">
            <span className="field-label">BUYER SHIPPING ADDRESS</span>
            <div className="address">
              <strong>Sarah Connor</strong>
              <span>100 Main Street, Suite 400</span>
              <span>San Francisco, CA 94105, United States</span>
            </div>
          </div>
          <div className="row-2">
            <label className="field">CARRIER SERVICE
              <span className="select-wrap">
                <select defaultValue="USPS Ground Advantage">
                  <option>USPS Ground Advantage</option>
                  <option>UPS Ground</option>
                </select>
                <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
              </span>
            </label>
            <label className="field">PACKAGE TYPE
              <span className="select-wrap">
                <select defaultValue="Bubble Mailer (3 oz weight)">
                  <option>Bubble Mailer (3 oz weight)</option>
                  <option>Small box</option>
                </select>
                <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
              </span>
            </label>
          </div>
          <label className="field">DECLARED INSURANCE COVERAGE
            <span className="select-wrap">
              <select defaultValue="Full coverage value ($3,180.00 declared value protection)">
                <option>Full coverage value ($3,180.00 declared value protection)</option>
                <option>No extra insurance</option>
              </select>
              <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
            </span>
          </label>
          <div className="form-actions">
            <button className="btn btn-lg" type="button" onClick={() => toast('Invoice pack-slip sent to the printer.')}>Print Invoice Pack-Slip</button>
            <button className="btn btn-primary btn-lg" type="button" style={{ flex: 1 }} onClick={() => toast('Shipping form generated for #39204-TCG.')}>Generate Shipping Form</button>
          </div>
        </section>
      </div>
    </>
  );
}
