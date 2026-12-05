import { categoryLabel } from '../category-label';
import { Category, kindLabel, kinds } from './model';

/** Visible categories grouped by kind, for a <select>. */
export function CategoryOptions({ categories }: { categories: Category[] }) {
  return kinds.map((kind) => (
    <optgroup key={kind} label={kindLabel[kind]}>
      {categories
        .filter((category) => category.kind === kind && !category.hidden)
        .map((category) => (
          <option key={category.id} value={category.id}>
            {categoryLabel(category.name)}
          </option>
        ))}
    </optgroup>
  ));
}
