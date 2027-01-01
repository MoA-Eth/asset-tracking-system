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
