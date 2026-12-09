import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { provideTestBackend } from '@app-testing/test-backend';
import { Colleague } from '@app/booking/models/meeting-booking';
import { AttendeePicker } from './attendee-picker';

const ana: Colleague = { id: 'u2', firstName: 'Ana', lastName: 'Pop', email: 'ana@x.ro' };
const andrei: Colleague = { id: 'u3', firstName: 'Andrei', lastName: 'Popa', email: 'andrei@x.ro' };
const nameless: Colleague = { id: 'u4', firstName: null, lastName: null, email: 'ops@x.ro' };
const me: Colleague = { id: 'u1', firstName: 'Olga', lastName: 'Org', email: 'olga@x.ro' };

describe('AttendeePicker', () => {
  let fixture: ComponentFixture<AttendeePicker>;
  let http: HttpTestingController;
  let added: Colleague[];
  let removed: Colleague[];

  const el = () => fixture.nativeElement as HTMLElement;
  const field = () => el().querySelector<HTMLInputElement>('input[role="combobox"]')!;
  const options = () => [...el().querySelectorAll<HTMLElement>('[role="option"]')];
  const key = (name: string) => {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
    field().dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };
  const tick = () => new Promise((resolve) => setTimeout(resolve));

  function typeText(text: string): void {
    field().value = text;
    field().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  /** Types, waits out the debounce and answers the search with `found`. */
  async function search(text: string, found: Colleague[]): Promise<void> {
    typeText(text);
    await tick();
    http
      .expectOne((r) => r.url === '/api/v1/users/search' && r.params.get('q') === text.trim())
      .flush(found);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [...provideTestBackend()] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AttendeePicker);
    fixture.componentRef.setInput('selected', []);
    fixture.componentRef.setInput('excludeIds', [me.id]);
    fixture.componentRef.setInput('debounceMs', 0);
    added = [];
    removed = [];
    fixture.componentInstance.added.subscribe((c) => {
      added.push(c);
      // The parent passes the new list back, as the booking form does.
      fixture.componentRef.setInput('selected', [...added]);
    });
    fixture.componentInstance.removed.subscribe((c) => removed.push(c));
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('does not search before two characters', async () => {
    typeText('a');
    await tick();

    http.expectNone((r) => r.url === '/api/v1/users/search');
    expect(field().getAttribute('aria-expanded')).toBe('false');
  });

  it('suggests colleagues by name with their e-mail, the first one active', async () => {
    await search('an', [ana, andrei, nameless]);

    expect(field().getAttribute('aria-expanded')).toBe('true');
    const words = (o: HTMLElement) =>
      [...o.querySelectorAll('span')].map((part) => part.textContent?.trim()).join(' ');
    expect(options().map(words)).toEqual([
      'Ana Pop ana@x.ro',
      'Andrei Popa andrei@x.ro',
      'ops@x.ro',
    ]);
    expect(field().getAttribute('aria-activedescendant')).toBe(options()[0].id);
    expect(options()[0].getAttribute('aria-selected')).toBe('true');
  });

  it('never suggests the organiser or someone already invited', async () => {
    fixture.componentRef.setInput('selected', [ana]);
    await search('ol', [me, ana, andrei]);

    expect(options().map((o) => o.dataset['suggestion'])).toEqual(['andrei@x.ro']);
  });

  it('picks with the arrow keys and Enter, without submitting the form, and clears the field', async () => {
    await search('an', [ana, andrei]);

    key('ArrowDown');
    expect(field().getAttribute('aria-activedescendant')).toBe(options()[1].id);
    const enter = key('Enter');

    expect(enter.defaultPrevented).toBe(true);
    expect(added).toEqual([andrei]);
    expect(field().value).toBe('');
    expect(field().getAttribute('aria-expanded')).toBe('false');
  });

  it('wraps around with the arrow keys', async () => {
    await search('an', [ana, andrei]);

    key('ArrowUp');
    expect(field().getAttribute('aria-activedescendant')).toBe(options()[1].id);
    key('ArrowDown');
    expect(field().getAttribute('aria-activedescendant')).toBe(options()[0].id);
  });

  it('picks with a click', async () => {
    await search('an', [ana, andrei]);
    options()[0].click();
    fixture.detectChanges();

    expect(added).toEqual([ana]);
  });

  it('shows the invited as chips that can be removed, and Backspace in the empty field removes the last', () => {
    fixture.componentRef.setInput('selected', [ana, nameless]);
    fixture.detectChanges();

    const chips = el().querySelectorAll('[data-attendee]');
    expect([...chips].map((c) => c.querySelector('span')?.textContent?.trim())).toEqual([
      'Ana Pop',
      'ops@x.ro',
    ]);
    el().querySelector<HTMLButtonElement>('[aria-label="Remove Ana Pop"]')!.click();
    expect(removed).toEqual([ana]);

    key('Backspace');
    expect(removed).toEqual([ana, nameless]);
  });

  it('closes the list with Escape without closing the dialog around it', async () => {
    await search('an', [ana]);
    const escape = key('Escape');

    expect(escape.defaultPrevented).toBe(true);
    expect(field().getAttribute('aria-expanded')).toBe('false');
    expect(key('Escape').defaultPrevented).toBe(false);
  });

  it('says when nobody matches, and when the search failed', async () => {
    await search('zz', []);
    expect(el().textContent).toContain('No colleague matches “zz”.');

    typeText('zzz');
    await tick();
    http
      .expectOne((r) => r.url === '/api/v1/users/search')
      .flush(null, { status: 500, statusText: 'Error' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el().textContent).toContain('Colleagues could not be searched.');
  });

  it('shows only the answer to the latest query', async () => {
    typeText('an');
    await tick();
    const slow = http.expectOne((r) => r.params.get('q') === 'an');
    typeText('and');
    await tick();
    http.expectOne((r) => r.params.get('q') === 'and').flush([andrei]);
    slow.flush([ana]);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(options().map((o) => o.dataset['suggestion'])).toEqual(['andrei@x.ro']);
  });

  it('waits for a pause in typing before it searches', async () => {
    fixture.componentRef.setInput('debounceMs', 50);
    typeText('an');
    typeText('ana');
    await tick();
    http.expectNone((r) => r.url === '/api/v1/users/search');

    await new Promise((resolve) => setTimeout(resolve, 60));
    http.expectOne((r) => r.params.get('q') === 'ana').flush([ana]);
  });
});
