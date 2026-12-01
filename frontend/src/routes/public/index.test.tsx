import { h, render } from 'preact';
import PublicPage from './index';

describe('PublicPage', () => {
  it('renders its heading', () => {
    const root = document.createElement('div');
    render(<PublicPage />, root);

    expect(root.querySelector('h1')?.textContent).toBe('This is a public page');
  });
});
