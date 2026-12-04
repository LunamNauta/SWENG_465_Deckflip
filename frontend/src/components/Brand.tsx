// The DeckFlip mark and name
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand">
      <div className="brand-mark">
        <div className="brand-logo">
          <img src="/assets/logo.png" alt="The DeckFlip website logo" width={18} height={16} />
        </div>
      </div>
      {compact ? null : (
        <div className="brand-copy">
          <p className="brand-name">DECK FLIP</p>
          <p className="brand-sub">SELLER WORKSPACE</p>
        </div>
      )}
    </div>
  );
}
