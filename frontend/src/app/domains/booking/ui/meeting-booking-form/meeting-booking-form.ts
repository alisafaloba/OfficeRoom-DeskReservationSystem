import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DeskBookingSettings } from '@app/booking/models/desk-booking';
import {
  Colleague,
  colleagueName,
  MEETING_DESCRIPTION_MAX,
  MEETING_TITLE_MAX,
  MeetingBooking,
  MeetingBookingInput,
} from '@app/booking/models/meeting-booking';
import { AttendeePicker } from '@app/booking/ui/attendee-picker/attendee-picker';
import {
  addDays,
  clock,
  hhmm,
  hoursOn,
  LocalSlot,
  minutes,
  timeSteps,
  zonedNow,
} from '@app/booking/util/desk-slots';
import { NOW } from '@app/booking/util/now';
import { Building } from '@app/spaces/models/building';

/** A meeting starts as this long, when the opening hours allow it. */
const DEFAULT_MINUTES = 60;

/**
 * Modal dialog to book a meeting room (E5.T4): a title, a date, a start and an end on the server's
 * time grid in the building's time zone, the attendees and an optional description. The seat
 * count (attendees plus the organiser) is checked against the room's capacity as the user picks,
 * so the form never sends a meeting that does not fit. Emits the input; the parent books it and
 * passes back the error or the confirmation.
 */
@Component({
  selector: 'app-meeting-booking-form',
  imports: [AttendeePicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './meeting-booking-form.html',
})
export class MeetingBookingForm {
  readonly resourceId = input.required<string>();
  readonly roomName = input.required<string>();
  /** Seats in the room; null while the room loads. */
  readonly capacity = input<number | null>(null);
  /** The room could not be loaded. */
  readonly roomError = input<string | null>(null);
  readonly building = input.required<Building>();
  /** From the server: horizon and time grid (shared with desk booking). */
  readonly settings = input.required<DeskBookingSettings>();
  /** The signed-in user: the organiser, never suggested as an attendee. */
  readonly organiserId = input.required<string>();
  /** Preselected date (`YYYY-MM-DD`), e.g. the one picked on the map; defaults to today. */
  readonly initialDate = input<string | null>(null);
  /** Preselected time (`HH:mm`), e.g. the range picked on the map, snapped to the time grid. */
  readonly initialSlot = input<LocalSlot | null>(null);
  readonly saving = input(false);
  readonly error = input<string | null>(null);
  /** Set once the meeting is stored; the dialog then shows it instead of the form. */
  readonly confirmation = input<MeetingBooking | null>(null);

  readonly submitted = output<MeetingBookingInput>();
  readonly closed = output<void>();

  protected readonly titleMax = MEETING_TITLE_MAX;
  protected readonly descriptionMax = MEETING_DESCRIPTION_MAX;
  protected readonly hhmm = hhmm;
  protected readonly name = colleagueName;

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly clock = inject(NOW);

  protected readonly timeZone = computed(() => this.building().timeZone);
  private readonly step = computed(() => this.settings().stepMinutes);
  private readonly now = computed(() => zonedNow(this.timeZone(), this.step(), this.clock()));
  protected readonly today = computed(() => this.now().date);
  protected readonly maxDaysAhead = computed(() => this.settings().maxDaysAhead);
  protected readonly lastDate = computed(() => addDays(this.today(), this.maxDaysAhead()));

  protected readonly title = signal('');
  protected readonly description = signal('');
  protected readonly attendees = signal<readonly Colleague[]>([]);
  protected readonly date = linkedSignal(() => this.initialDate() ?? this.today());

  /** Opening hours of the picked date, `null` when the building is closed. */
  protected readonly hours = computed(() => hoursOn(this.building(), this.date()), {
    equal: (a, b) => a === b || (!!a && !!b && a.start === b.start && a.end === b.end),
  });

  /** For today, nothing starts before this (`HH:mm`); `null` for later dates. */
  private readonly earliestStart = computed(() =>
    this.date() === this.today() ? this.now().earliestStart : null,
  );

  /** Every step from opening time (today: from now) up to the last one before closing. */
  protected readonly startChoices = computed(() => {
    const hours = this.hours();
    const earliest = this.earliestStart();
    if (!hours) return [];
    return timeSteps(hours.start, hours.end, this.step())
      .slice(0, -1)
      .filter((t) => !earliest || t >= earliest);
  });
  /** Open today, but nothing is left to book. */
  protected readonly dayOver = computed(
    () => this.hours() !== null && this.startChoices().length === 0,
  );

  /** Kept while it is still a choice; first the picked time on the map, else the first step. */
  protected readonly startTime = linkedSignal<readonly string[], string>({
    source: this.startChoices,
    computation: (choices, previous) => {
      if (previous && choices.includes(previous.value)) return previous.value;
      const initial = untracked(this.initialSlot);
      return (initial && choices.find((t) => t >= initial.start)) || (choices[0] ?? '');
    },
  });
  protected readonly endChoices = computed(() => {
    const hours = this.hours();
    const start = this.startTime();
    return hours ? timeSteps(hours.start, hours.end, this.step()).filter((t) => t > start) : [];
  });
  /** Kept while it is still a choice; first the picked time on the map, else an hour long. */
  protected readonly endTime = linkedSignal<readonly string[], string>({
    source: this.endChoices,
    computation: (choices, previous) => {
      if (previous && choices.includes(previous.value)) return previous.value;
      const initial = untracked(this.initialSlot);
      const fromMap = initial ? choices.filter((t) => t <= initial.end).at(-1) : undefined;
      const hourLater = clock(minutes(untracked(this.startTime)) + DEFAULT_MINUTES);
      return fromMap ?? choices.find((t) => t === hourLater) ?? choices.at(-1) ?? '';
    },
  });

  /** Everyone in the meeting: the attendees plus the organiser. */
  protected readonly people = computed(() => this.attendees().length + 1);
  protected readonly overCapacity = computed(() => {
    const capacity = this.capacity();
    return capacity !== null && this.people() > capacity;
  });
  protected readonly excludeIds = computed(() => [this.organiserId()]);

  protected readonly titleTrimmed = computed(() => this.title().trim());
  protected readonly titleTooLong = computed(() => this.titleTrimmed().length > MEETING_TITLE_MAX);
  protected readonly descriptionTooLong = computed(
    () => this.description().length > MEETING_DESCRIPTION_MAX,
  );
  /** Shown once the user has tried to send without a title. */
  protected readonly titleMissing = signal(false);

  protected readonly canSubmit = computed(() => {
    if (this.saving() || this.capacity() === null || !this.hours() || this.dayOver()) return false;
    if (this.date() < this.today() || this.date() > this.lastDate()) return false;
    if (this.titleTooLong() || this.descriptionTooLong() || this.overCapacity()) return false;
    return this.startTime() !== '' && this.endTime() > this.startTime();
  });

  constructor() {
    // Native modal: focus trap, Escape and backdrop come from the browser.
    effect(() => {
      const el = this.dialog().nativeElement;
      if (!el.open) el.showModal();
    });
  }

  protected onTitle(event: Event): void {
    this.title.set((event.target as HTMLInputElement).value);
    if (this.titleTrimmed()) this.titleMissing.set(false);
  }

  protected onDescription(event: Event): void {
    this.description.set((event.target as HTMLTextAreaElement).value);
  }

  protected onDate(event: Event): void {
    this.date.set((event.target as HTMLInputElement).value);
  }

  protected onStart(event: Event): void {
    this.startTime.set((event.target as HTMLSelectElement).value);
  }

  protected onEnd(event: Event): void {
    this.endTime.set((event.target as HTMLSelectElement).value);
  }

  protected addAttendee(colleague: Colleague): void {
    this.attendees.update((list) =>
      list.some((c) => c.id === colleague.id) ? list : [...list, colleague],
    );
  }

  protected removeAttendee(colleague: Colleague): void {
    this.attendees.update((list) => list.filter((c) => c.id !== colleague.id));
  }

  protected save(): void {
    if (!this.titleTrimmed()) {
      this.titleMissing.set(true);
      return;
    }
    if (!this.canSubmit()) return;
    const description = this.description().trim();
    this.submitted.emit({
      resourceId: this.resourceId(),
      date: this.date(),
      startTime: this.startTime(),
      endTime: this.endTime(),
      title: this.titleTrimmed(),
      description: description || null,
      attendeeIds: this.attendees().map((c) => c.id),
    });
  }
}
