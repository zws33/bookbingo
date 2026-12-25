import { describe, it, expect } from 'vitest';
import { render, screen } from '../testing/test-utils';
import { expectNoAxeViolations } from '../testing/axe';
import { NotFoundPage } from './NotFoundPage';

describe('NotFoundPage', () => {
  it('explains the page is missing and offers a way forward', () => {
    render(<NotFoundPage />);

    expect(
      screen.getByRole('heading', { name: 'Page not found' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Go to your books' }),
    ).toHaveAttribute('href', '/');
    expect(
      screen.getByRole('link', { name: 'Your challenges' }),
    ).toHaveAttribute('href', '/challenges');
  });

  it('has no axe violations', async () => {
    // The app shell supplies the `main` landmark around the page.
    render(
      <main>
        <NotFoundPage />
      </main>,
    );

    await expectNoAxeViolations();
  });
});
