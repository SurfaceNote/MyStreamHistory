import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { legacyOverlaySettings, OwnerOverlay } from '../../../../features/overlay/overlay.model';
import { AnalyticsService } from '../../../../service/analytics.service';
import { SettingsService } from '../../../../service/settings.service';
import { OverlaySettingsComponent } from './overlay-settings.component';

const TOKEN = 'abcdefghijklmnopqrstuvwxyz_-0123';
const NEW_TOKEN = 'ZYXWVUTSRQPONMLKJIHGFEDCBA_-0123';

describe('OverlaySettingsComponent', () => {
  let fixture: ComponentFixture<OverlaySettingsComponent>;
  let component: OverlaySettingsComponent;
  let analytics: jasmine.SpyObj<AnalyticsService>;
  let api: jasmine.SpyObj<SettingsService>;
  let saved: OwnerOverlay;

  beforeEach(() => {
    saved = { token: TOKEN, settings: { ...legacyOverlaySettings('en'), stream: { enabled: true, intervalMinutes: 10 } } };
    analytics = jasmine.createSpyObj<AnalyticsService>('AnalyticsService', ['trackEvent']);
    api = jasmine.createSpyObj<SettingsService>('SettingsService', ['getOverlay', 'saveOverlay', 'rotateOverlayToken']);
    api.getOverlay.and.callFake(() => of(saved));
    api.saveOverlay.and.callFake(settings => of({ token: TOKEN, settings }));
    api.rotateOverlayToken.and.callFake(() => of({ ...saved, token: NEW_TOKEN }));
    TestBed.configureTestingModule({
      imports: [OverlaySettingsComponent],
      providers: [{ provide: SettingsService, useValue: api }, { provide: AnalyticsService, useValue: analytics }],
    });
  });

  function open(): void {
    fixture = TestBed.createComponent(OverlaySettingsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }
  const find = <T extends HTMLElement>(selector: string): T => fixture.nativeElement.querySelector(selector);
  const button = (text: string): HTMLButtonElement =>
    [...fixture.nativeElement.querySelectorAll('button')].find((item: HTMLElement) => item.textContent!.trim() === text);
  function click(text: string): void { button(text).click(); fixture.detectChanges(); }

  it('hides the link until asked, but copies the real one', async () => {
    open();
    const write = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    expect(fixture.nativeElement.innerHTML).not.toContain(TOKEN);
    expect(find<HTMLInputElement>('#overlay-url').value).not.toContain(TOKEN);
    await component.copyLink();
    expect(write).toHaveBeenCalledOnceWith(`${location.origin}/overlay/${TOKEN}`);
    expect(analytics.trackEvent).toHaveBeenCalledOnceWith('overlay_link_copy');
    click('Show');
    expect(find<HTMLInputElement>('#overlay-url').value).toBe(`${location.origin}/overlay/${TOKEN}`);
  });

  it('reveals the link when it cannot be copied and does not track that', async () => {
    open();
    spyOn(navigator.clipboard, 'writeText').and.rejectWith(new Error('denied'));
    await component.copyLink();
    expect(component.revealed()).toBeTrue();
    expect(analytics.trackEvent).not.toHaveBeenCalled();
  });

  it('sets the interval with a slider from 1 to 60 minutes and saves it', () => {
    open();
    const slider = find<HTMLInputElement>('#overlay-interval-stream');
    expect([slider.min, slider.max, slider.step, slider.value]).toEqual(['1', '60', '1', '10']);
    expect(button('Save')).toBeUndefined();

    slider.value = '7';
    slider.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('every 7 min');
    click('Save');
    expect(api.saveOverlay.calls.mostRecent().args[0].stream).toEqual({ enabled: true, intervalMinutes: 7 });
    expect(button('Save')).toBeUndefined();
    expect(fixture.nativeElement.textContent).toContain('OBS will pick up the changes');
  });

  it('keeps the changes when saving fails, and can discard them', () => {
    api.saveOverlay.and.returnValue(throwError(() => new Error('offline')));
    open();
    component.update({ rows: 3 });
    fixture.detectChanges();
    click('Save');
    expect(component.draft()!.rows).toBe(3);
    expect(fixture.nativeElement.textContent).toContain('Could not save');
    click('Discard');
    expect(component.draft()!.rows).toBe(10);
    expect(component.dirty()).toBeFalse();
  });

  it('previews unsaved settings and warns when the tops do not fit or are all off', () => {
    open();
    component.update({ style: 'compact', rows: 5, showAvatars: false });
    fixture.detectChanges();
    expect(find('.leaderboard').classList).toContain('compact');
    expect(fixture.nativeElement.querySelectorAll('.viewer-row').length).toBe(5);
    expect(find('.leaderboard .avatar-placeholder')).toBeNull();
    expect(find('.warning')).toBeNull();

    const every = { enabled: true, intervalMinutes: 1 };
    component.update({ stream: every, month: every, all: every, durationSeconds: 30 });
    fixture.detectChanges();
    expect(find('.warning').textContent).toContain('less often');
    const off = { enabled: false, intervalMinutes: 1 };
    component.update({ stream: off, month: off, all: off });
    fixture.detectChanges();
    expect(find('.warning').textContent).toContain('stays empty');
  });

  it('issues a new link only after a confirmation and keeps unsaved changes', () => {
    open();
    component.update({ rows: 3 });
    fixture.detectChanges();
    click('Issue a new link');
    expect(api.rotateOverlayToken).not.toHaveBeenCalled();
    click('Cancel');
    click('Issue a new link');
    click('Issue a new link');
    expect(api.rotateOverlayToken).toHaveBeenCalledTimes(1);
    expect(component.url()).toContain(NEW_TOKEN);
    expect(component.draft()!.rows).toBe(3);
  });

  it('offers to try again when the settings do not load', () => {
    api.getOverlay.and.returnValues(throwError(() => new Error('offline')), of(saved));
    open();
    click('Try again');
    expect(find('#overlay-url')).not.toBeNull();
  });
});
