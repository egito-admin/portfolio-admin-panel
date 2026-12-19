/**
 * Matches each page the mock's frame loads with the hello the site's bridge sends from it,
 * to tell a page without the bridge from a slow one. A hello can come before the page's
 * load event, which waits for every picture and embedded game on it, or after it, so
 * neither time says anything on its own. The live site's scripts run before its load
 * event, so its hello comes first, while the dev server's often comes after.
 */
export class HelloMatcher {
  /** A hello no load has claimed yet. */
  private early = false;
  /** The number of the load still waiting for its hello, or 0. */
  private waiting = 0;
  private loads = 0;

  hello() {
    if (this.waiting) this.waiting = 0;
    else this.early = true;
  }

  /** A page finished loading. Returns its number, to ask `silent` about later, or null when it already said hello. */
  load(): number | null {
    this.loads += 1;
    if (this.early) {
      this.early = false;
      this.waiting = 0;
      return null;
    }
    return (this.waiting = this.loads);
  }

  /** Whether that load is still the latest and never said hello. */
  silent(load: number) {
    return this.waiting === load;
  }
}
