import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PictorialOptions } from './pictorial-options';

const choices = ['Tops', 'Bottoms'].map((value) => ({
  value,
  picture: <span />,
}));
afterEach(() => vi.restoreAllMocks());

it('keeps an initially unselected radio controlled through selection and reset without React warnings', () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const onChange = vi.fn();
  const view = render(
    <PictorialOptions legend="Group" choices={choices} onChange={onChange} />,
  );
  const tops = screen.getByRole('radio', { name: 'Tops' });
  expect(tops).not.toBeChecked();
  fireEvent.click(tops);
  expect(onChange).toHaveBeenCalledWith('Tops');
  view.rerender(
    <PictorialOptions
      legend="Group"
      choices={choices}
      value="Tops"
      onChange={onChange}
    />,
  );
  expect(tops).toBeChecked();
  view.rerender(
    <PictorialOptions legend="Group" choices={choices} onChange={onChange} />,
  );
  expect(tops).not.toBeChecked();
  expect(errors).not.toHaveBeenCalled();
});

it('treats missing controlled checkbox values as an empty selection', () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const onValuesChange = vi.fn();
  const view = render(
    <PictorialOptions
      legend="Groups"
      multiple
      choices={choices}
      onValuesChange={onValuesChange}
    />,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'Tops' }));
  expect(onValuesChange).toHaveBeenLastCalledWith(['Tops']);
  view.rerender(
    <PictorialOptions
      legend="Groups"
      multiple
      choices={choices}
      values={['Tops']}
      onValuesChange={onValuesChange}
    />,
  );
  expect(screen.getByRole('checkbox', { name: 'Tops' })).toBeChecked();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Tops' }));
  expect(onValuesChange).toHaveBeenLastCalledWith([]);
  expect(errors).not.toHaveBeenCalled();
});

it('preserves default-only preview inputs as selectable uncontrolled controls', () => {
  render(
    <PictorialOptions legend="Group" choices={choices} defaultValue="Tops" />,
  );
  expect(screen.getByRole('radio', { name: 'Tops' })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: 'Bottoms' }));
  expect(screen.getByRole('radio', { name: 'Bottoms' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Tops' })).not.toBeChecked();
});
