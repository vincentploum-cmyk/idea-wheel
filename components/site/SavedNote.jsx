/** Says the board on the page is the browser's saved copy, until the server's answer replaces or confirms it. */
export default function SavedNote({ at, failed = false }) {
  if (!at) return null;
  const time = new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return <span role="status">Saved copy from {time}{failed ? ', not updated' : ', checking for changes…'} · </span>;
}
