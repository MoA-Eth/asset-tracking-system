/**
 * The hidden native <select> React Aria keeps in step with a SelectField (or FilterSelect), found by the
 * field's label, so tests can pick with user.selectOptions(selectField('Role'), 'ADMIN') and read its value.
 */
export function selectField(label: string | RegExp, root: ParentNode = document.body): HTMLSelectElement {
  const matches = (text: string) => (typeof label === 'string' ? text === label : label.test(text));
  const fields = Array.from(root.querySelectorAll<HTMLElement>('[data-select-label]')).filter((el) =>
    matches(el.dataset.selectLabel ?? ''),
  );
  if (fields.length !== 1) {
    throw new Error(`selectField: expected one field labelled ${String(label)}, found ${fields.length}`);
  }
  const select = fields[0].querySelector('select');
  if (!select) throw new Error(`selectField: the field labelled ${String(label)} has no hidden select`);
  return select;
}

/** The choices a field offers, as shown (leaving out the blank entry React Aria adds to its hidden select) */
export function optionLabels(select: HTMLSelectElement): string[] {
  return Array.from(select.options)
    .filter((o) => o.value !== '')
    .map((o) => o.textContent ?? '');
}

/** The field's hidden select, or null when no field has that label (for "not shown" checks) */
export function querySelectField(label: string | RegExp, root: ParentNode = document.body): HTMLSelectElement | null {
  const matches = (text: string) => (typeof label === 'string' ? text === label : label.test(text));
  const field = Array.from(root.querySelectorAll<HTMLElement>('[data-select-label]')).find((el) => matches(el.dataset.selectLabel ?? ''));
  return field?.querySelector('select') ?? null;
}
