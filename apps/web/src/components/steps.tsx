export function Steps({
  labels,
  current,
  onSelect,
  blocked,
}: {
  labels: readonly string[];
  current: number;
  onSelect: (index: number) => void;
  blocked?: (index: number) => boolean;
}) {
  return (
    <nav className="document-steps" aria-label="Document sections">
      <ol>
        {labels.map((label, index) => (
          <li key={label}>
            <button
              type="button"
              disabled={blocked?.(index)}
              aria-current={index === current ? 'step' : undefined}
              onClick={() => onSelect(index)}
            >
              <span className="step-number">{index + 1}</span>
              {label}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
