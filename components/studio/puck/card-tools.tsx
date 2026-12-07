/**
 * Editor only (debug list 33): a card of a block's list (scenarios, pipeline steps, technologies, Geo Index data sets)
 * gets «earlier / later» buttons and a grip to drag it. The card itself carries `data-pk-card={index}`, its list —
 * `data-pk-cards="<prop name>"`. The canvas code (card-reorder.ts) moves the item in the block's props.
 */
export function CardTools({ index, count }: { index: number; count: number }) {
  return (
    <span className="pk-card-tools">
      <button type="button" data-pk-card-move="-1" disabled={index === 0} aria-label="Переместить карточку раньше">
        ←
      </button>
      <span className="pk-card-grip" data-pk-card-grip="" title="Потяните, чтобы переставить карточку" aria-hidden="true">
        ⠿
      </span>
      <button type="button" data-pk-card-move="1" disabled={index === count - 1} aria-label="Переместить карточку позже">
        →
      </button>
    </span>
  );
}
