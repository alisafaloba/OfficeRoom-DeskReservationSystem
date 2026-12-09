import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { MeetingBookingClient } from '@app/booking/data/meeting-booking-client';
import { Colleague, colleagueName } from '@app/booking/models/meeting-booking';

/** The server answers nothing for shorter queries, so the picker does not ask. */
export const MIN_QUERY_LENGTH = 2;

/**
 * Picks meeting attendees (E5.T4): type part of a colleague's name or e-mail, pick them from the
 * suggestions, and they join the list above as removable chips. Follows the ARIA combobox pattern:
 * arrow keys move through the suggestions, Enter picks, Escape closes the list, and Backspace in
 * the empty field removes the last chip. Only the latest search is shown, so a slow answer to an
 * older query never replaces a newer one.
 *
 * The picker owns the search, the parent owns the list: it gets `added` and `removed` and passes
 * the new list back through `selected`.
 */
@Component({
  selector: 'app-attendee-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './attendee-picker.html',
})
export class AttendeePicker {
  readonly selected = input.required<readonly Colleague[]>();
  /** Never suggested, e.g. the organiser. */
  readonly excludeIds = input<readonly string[]>([]);
  readonly disabled = input(false);
  /** Id of the text field, for the label in the parent. */
  readonly inputId = input('attendee-search');
  /** Pause after the last key before searching. */
  readonly debounceMs = input(250);

  readonly added = output<Colleague>();
  readonly removed = output<Colleague>();

  private readonly client = inject(MeetingBookingClient);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  protected readonly query = signal('');
  private readonly results = signal<readonly Colleague[]>([]);
  protected readonly searching = signal(false);
  protected readonly failed = signal(false);
  /** The list is open: the user typed enough and has not picked or pressed Escape since. */
  protected readonly open = signal(false);
  protected readonly activeIndex = signal(-1);

  /** Suggestions minus everyone already on the list or excluded. */
  protected readonly suggestions = computed(() => {
    const taken = new Set([...this.excludeIds(), ...this.selected().map((c) => c.id)]);
    return this.results().filter((c) => !taken.has(c.id));
  });
  protected readonly listId = computed(() => `${this.inputId()}-suggestions`);
  protected readonly activeId = computed(() => {
    const index = this.activeIndex();
    return this.open() && index >= 0 && index < this.suggestions().length
      ? this.optionId(index)
      : null;
  });
  protected readonly tooShort = computed(() => this.query().trim().length < MIN_QUERY_LENGTH);

  protected readonly name = colleagueName;

  private timer: ReturnType<typeof setTimeout> | undefined;
  private run = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  protected removeLabel(colleague: Colleague): string {
    const name = colleagueName(colleague);
    return $localize`:@@attendeePicker.remove:Remove ${name}:name:`;
  }

  protected optionId(index: number): string {
    return `${this.inputId()}-option-${index}`;
  }

  protected onInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.query.set(value);
    clearTimeout(this.timer);
    this.run++;
    this.failed.set(false);
    if (value.trim().length < MIN_QUERY_LENGTH) {
      this.results.set([]);
      this.searching.set(false);
      this.open.set(false);
      return;
    }
    this.searching.set(true);
    this.open.set(true);
    this.timer = setTimeout(() => void this.search(value.trim()), this.debounceMs());
  }

  private async search(query: string): Promise<void> {
    const run = ++this.run;
    try {
      const found = await firstValueFrom(this.client.searchColleagues(query));
      if (run !== this.run) return;
      this.results.set(found);
      this.activeIndex.set(this.suggestions().length > 0 ? 0 : -1);
    } catch {
      if (run !== this.run) return;
      this.results.set([]);
      this.failed.set(true);
    } finally {
      if (run === this.run) this.searching.set(false);
    }
  }

  protected onKeydown(event: KeyboardEvent): void {
    const count = this.suggestions().length;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (!this.open() && !this.tooShort()) this.open.set(true);
        if (count > 0) this.activeIndex.update((i) => (i + 1) % count);
        return;
      case 'ArrowUp':
        event.preventDefault();
        if (count > 0) this.activeIndex.update((i) => (i <= 0 ? count - 1 : i - 1));
        return;
      case 'Enter': {
        // Never submits the surrounding form: Enter here means "pick".
        event.preventDefault();
        const active = this.suggestions()[this.activeIndex()];
        if (this.open() && active) this.choose(active);
        return;
      }
      case 'Escape':
        if (this.open()) {
          // Closes the list, not the dialog around it.
          event.preventDefault();
          event.stopPropagation();
          this.open.set(false);
        }
        return;
      case 'Backspace': {
        const last = this.selected().at(-1);
        if (this.query() === '' && last) this.removed.emit(last);
        return;
      }
    }
  }

  protected choose(colleague: Colleague): void {
    this.added.emit(colleague);
    clearTimeout(this.timer);
    this.run++;
    this.query.set('');
    this.results.set([]);
    this.searching.set(false);
    this.open.set(false);
    this.activeIndex.set(-1);
    this.field().nativeElement.focus();
  }

  protected remove(colleague: Colleague): void {
    this.removed.emit(colleague);
    this.field().nativeElement.focus();
  }

  protected onBlur(): void {
    this.open.set(false);
  }

  protected onFocus(): void {
    if (!this.tooShort()) this.open.set(true);
  }
}
