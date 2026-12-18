import { REPOSITORY_URL } from './Toolbar'
import type { RenderMode } from './renderer'

/** What this page is — shown above the scratch editor. */
export const About = ({ mode }: { mode: RenderMode }) => (
  <header className="border-b border-base-300 px-6 py-4 text-sm">
    <h1 className="text-base font-semibold">Planet Preview</h1>
    <p className="mt-1 opacity-80">
      A playground for the markdown renderer behind Planet, my personal website:
      GitHub-flavoured markdown plus link cards, code highlighting, math and
      diagrams. Type or paste on the left to try it — and if you'd like
      rendering like this for your own site, the source is on GitHub under the
      MIT license.
    </p>
    <p className="mt-2 opacity-60">
      {mode === 'browser' ? (
        'Your browser renders this draft locally. Link cards, images and embeds may contact external sites.'
      ) : (
        <>
          This mode sends your draft to the server for rendering.{' '}
          <a className="link" href="?render=browser">
            Browser mode
          </a>{' '}
          keeps a separate draft and restores drafts saved before the modes were
          separated.
        </>
      )}{' '}
      <a
        href={REPOSITORY_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="link"
      >
        Source on GitHub
      </a>
    </p>
  </header>
)
