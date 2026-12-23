import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { ArticleEditorComponent } from './article-editor.component';
import { Article } from './content.models';
import { CONTENT_API_BASE } from './content.service';

describe('Article editor writing and persistence', () => {
  let fixture: ComponentFixture<ArticleEditorComponent>;
  let http: HttpTestingController;
  let draft: Article;
  let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  const endpoint = '/api/content/admin/articles/draft-id';

  beforeEach(() => {
    draft = {
      id: 'draft-id', language: 'en', translationGroupId: 'group-id', translations: [], type: 'news', slug: 'untitled-123', title: '', summary: '',
      seoTitle: '', seoDescription: '', coverId: null, revision: 1,
      slugLocked: false, publishedAt: null, updatedAt: '',
      body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Existing draft text' }] }] }
    };
    params = new BehaviorSubject(convertToParamMap({ id: draft.id }));
    TestBed.configureTestingModule({
      imports: [ArticleEditorComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: CONTENT_API_BASE, useValue: '/api' },
        { provide: ActivatedRoute, useValue: { paramMap: params } }]
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ArticleEditorComponent);
    fixture.detectChanges();
  });

  afterEach(() => { fixture.destroy(); http.verify(); });

  function load(): void {
    http.expectOne(endpoint).flush(structuredClone(draft));
    flushMicrotasks();
    http.expectOne('/api/content/admin/media').flush([]);
    fixture.detectChanges();
    flushMicrotasks();
    fixture.detectChanges();
    tick(0);
  }

  it('allows correcting a published slug through the form and autosaves it', fakeAsync(() => {
    draft = { ...draft, slug: 'tyop', slugLocked: true, publishedAt: '2026-10-02T00:00:00Z' };
    load();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[maxlength="100"]');
    expect(input.disabled).toBeFalse();
    expect(fixture.nativeElement.textContent).toContain('Links to the old URL will stop working');
    input.value = 'corrected';
    input.dispatchEvent(new Event('input'));
    tick(1200);
    const save = http.expectOne(endpoint);
    expect(save.request.body.slug).toBe('corrected');
    save.flush({ ...draft, slug: 'corrected', revision: 2 });
    flushMicrotasks();
    fixture.componentInstance.article!.title = 'New headline';
    fixture.componentInstance.titleChanged();
    expect(fixture.componentInstance.article!.slug).toBe('corrected');
    tick(1200);
    http.expectOne(endpoint).flush({ ...draft, slug: 'corrected', revision: 3 });
    flushMicrotasks();
  }));

  it('deletes from the editor without saving invalid pending changes and allows navigation', fakeAsync(() => {
    load();
    const component = fixture.componentInstance;
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.callFake(async () => component.flush());
    spyOn(window, 'confirm').and.returnValue(true);
    component.article!.slug = '';
    component.changed();
    fixture.nativeElement.querySelector('.delete-article').click();
    const request = http.expectOne(endpoint + '?revision=1');
    expect(request.request.method).toBe('DELETE');
    tick(1200);
    http.expectNone(request => request.method === 'PUT');
    request.flush(null);
    flushMicrotasks();
    expect(navigate).toHaveBeenCalledWith(['/admin/publications']);
    expect(component.article).toBeNull();
    expect(component.busy).toBeFalse();
    const event = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
    component.beforeUnload(event);
    expect(event.defaultPrevented).toBeFalse();
  }));

  it('waits for an in-flight save before deleting with the latest revision', fakeAsync(() => {
    load();
    const component = fixture.componentInstance;
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    spyOn(window, 'confirm').and.returnValue(true);
    component.changed();
    void component.flush();
    const save = http.expectOne(endpoint);
    component.changed();
    void component.deleteArticle();
    http.expectNone(request => request.method === 'DELETE');
    save.flush({ ...draft, revision: 2 });
    flushMicrotasks();
    const deletion = http.expectOne(endpoint + '?revision=2');
    expect(deletion.request.method).toBe('DELETE');
    deletion.flush(null);
    flushMicrotasks();
    tick(1200);
    http.expectNone(request => request.method === 'PUT');
  }));

  it('keeps the article when deletion is cancelled or rejected by a revision conflict', fakeAsync(() => {
    load();
    const confirm = spyOn(window, 'confirm').and.returnValue(false);
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    const component = fixture.componentInstance;
    void component.deleteArticle();
    flushMicrotasks();
    http.expectNone(request => request.method === 'DELETE');
    confirm.and.returnValue(true);
    void component.deleteArticle();
    http.expectOne(endpoint + '?revision=1').flush('This article was changed in another tab.', { status: 409, statusText: 'Conflict' });
    flushMicrotasks();
    expect(component.article).not.toBeNull();
    expect(component.error).toContain('Reload before saving');
    expect(component.busy).toBeFalse();
    expect(component.editor!.isEditable).toBeTrue();
    expect(navigate).not.toHaveBeenCalled();
  }));

  it('restores a wiped draft through the form including published images, video and metadata', fakeAsync(() => {
    draft = { ...draft, slug: 'corrected', slugLocked: true, publishedAt: '2026-10-02T00:00:00Z' };
    load();
    const component = fixture.componentInstance;
    const confirm = spyOn(window, 'confirm').and.returnValue(true);
    component.editor!.commands.clearContent();
    component.article!.slug = '';
    const coverId = '11111111-1111-1111-1111-111111111111';
    const restored: Article = { ...draft, title: 'Published headline', summary: 'Published summary',
      seoTitle: 'Published SEO title', seoDescription: 'Published SEO description', coverId, revision: 2,
      body: { type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Published text' }] },
        { type: 'image', attrs: { src: `/content/media/${coverId}`, alt: 'Cover' } },
        { type: 'youtube', attrs: { videoId: 'dQw4w9WgXcQ' } }
      ] } };
    fixture.nativeElement.querySelector('.restore-draft').click();
    fixture.detectChanges();
    expect(confirm).toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('fieldset').disabled).toBeTrue();
    expect(component.editor!.isEditable).toBeFalse();
    const request = http.expectOne(endpoint + '/restore');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toBe(1);
    tick(1200);
    http.expectNone(request => request.method === 'PUT');
    request.flush(restored);
    flushMicrotasks();
    expect(component.editorReady).toBeFalse();
    http.expectOne(`/api/content/media/${coverId}`).flush(new Blob(['image'], { type: 'image/png' }));
    flushMicrotasks();
    fixture.detectChanges();
    expect(component.article).toEqual(restored);
    expect(component.editor!.getText()).toContain('Published text');
    expect(component.editor!.getJSON().content?.some(node => node.type === 'youtube')).toBeTrue();
    expect(component.coverPreview).toMatch(/^blob:/);
    expect(component.editorReady).toBeTrue();
    expect(component.editor!.isEditable).toBeTrue();
    expect(component.busy).toBeFalse();
    expect(component.saveState).toBe('Saved');
    expect(component.publicationRequirements).toEqual([]);
    expect(fixture.nativeElement.querySelector('fieldset').disabled).toBeFalse();
    tick(1200);
    http.expectNone(request => request.method === 'PUT');
    component.editor!.commands.insertContent(' Next edit');
    tick(1200);
    const save = http.expectOne(endpoint);
    expect(save.request.body.revision).toBe(2);
    expect(JSON.stringify(save.request.body.body)).toContain(`/content/media/${coverId}`);
    expect(JSON.stringify(save.request.body.body)).not.toContain('blob:');
    save.flush({ ...restored, revision: 3 });
    flushMicrotasks();
  }));

  it('waits for an in-flight save and prevents discarded edits from overwriting restoration', fakeAsync(() => {
    draft = { ...draft, slugLocked: true, publishedAt: '2026-10-02T00:00:00Z' };
    load();
    const component = fixture.componentInstance;
    spyOn(window, 'confirm').and.returnValue(true);
    component.editor!.commands.clearContent();
    void component.flush();
    const save = http.expectOne(endpoint);
    component.changed();
    void component.restoreDraft();
    http.expectNone(endpoint + '/restore');
    save.flush({ ...draft, revision: 2 });
    flushMicrotasks();
    const restore = http.expectOne(endpoint + '/restore');
    expect(restore.request.body).toBe(2);
    restore.flush({ ...draft, revision: 3 });
    flushMicrotasks();
    tick(1200);
    http.expectNone(request => request.method === 'PUT');
    expect(component.editor!.getText()).toContain('Existing draft text');
    expect(component.article!.revision).toBe(3);
    const event = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
    component.beforeUnload(event);
    expect(event.defaultPrevented).toBeFalse();
  }));

  it('keeps draft edits when restoration is cancelled or conflicts with another tab', fakeAsync(() => {
    draft = { ...draft, slugLocked: true, publishedAt: '2026-10-02T00:00:00Z' };
    load();
    const component = fixture.componentInstance;
    const confirm = spyOn(window, 'confirm').and.returnValue(false);
    component.editor!.commands.insertContent(' Keep these edits');
    void component.restoreDraft();
    http.expectNone(endpoint + '/restore');
    confirm.and.returnValue(true);
    void component.restoreDraft();
    const request = http.expectOne(endpoint + '/restore');
    tick(1200);
    request.flush('This article was changed in another tab.', { status: 409, statusText: 'Conflict' });
    flushMicrotasks();
    expect(component.editor!.getText()).toContain('Keep these edits');
    expect(component.error).toContain('Reload before saving');
    expect(component.busy).toBeFalse();
    expect(component.restoring).toBeFalse();
    expect(component.editor!.isEditable).toBeTrue();
    const event = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
    component.beforeUnload(event);
    expect(event.defaultPrevented).toBeTrue();
  }));

  it('does not offer restoration for a draft without a publication', fakeAsync(() => {
    load();
    const confirm = spyOn(window, 'confirm');
    expect(fixture.nativeElement.querySelector('.restore-draft')).toBeNull();
    void fixture.componentInstance.restoreDraft();
    flushMicrotasks();
    expect(confirm).not.toHaveBeenCalled();
    http.expectNone(endpoint + '/restore');
  }));

  it('creates a manual translation draft after saving pending source changes', fakeAsync(() => {
    load();
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    fixture.componentInstance.article!.title = 'Source title';
    fixture.componentInstance.changed();
    fixture.nativeElement.querySelector('button.language[aria-label="Create translation: Русский"]').click();
    const save = http.expectOne(endpoint);
    save.flush({ ...draft, title: 'Source title', revision: 2 }); flushMicrotasks();
    const translation = http.expectOne(endpoint + '/translations');
    expect(translation.request.method).toBe('POST');
    expect(translation.request.body).toEqual({ language: 'ru' });
    translation.flush({ ...draft, id: 'translation-id', language: 'ru' }); flushMicrotasks();
    expect(navigate).toHaveBeenCalledWith(['/admin/publications', 'translation-id']);
    http.expectNone(request => request.url.endsWith('/publish'));
    tick(1200); flushMicrotasks();
  }));

  const version = (id: string, language: 'en' | 'ru' | 'de', publishedAt: string | null = null) =>
    ({ id, language, type: 'news' as const, slug: id, path: '', publishedAt });
  const text = (value: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }] });

  it('switches between language versions and ignores a late answer of the one left behind', fakeAsync(() => {
    draft.translations = [version('draft-id', 'en', '2026-10-02T00:00:00Z'), version('ru-id', 'ru'), version('de-id', 'de')];
    load();
    const tabs: HTMLAnchorElement[] = [...fixture.nativeElement.querySelectorAll('a.language')];
    expect(tabs.map(tab => tab.getAttribute('href'))).toEqual(['/admin/publications/draft-id', '/admin/publications/ru-id', '/admin/publications/de-id']);
    expect(tabs.map(tab => tab.getAttribute('aria-current'))).toEqual(['page', null, null]);
    expect(tabs[0].textContent).toContain('Published');
    expect(tabs[1].textContent).toContain('Draft');
    expect(fixture.nativeElement.querySelectorAll('button.language').length).toBe(2);

    params.next(convertToParamMap({ id: 'ru-id' }));
    params.next(convertToParamMap({ id: 'de-id' }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('fieldset').disabled).toBeTrue();
    http.expectOne('/api/content/admin/articles/de-id').flush({ ...draft, id: 'de-id', language: 'de', title: 'Titel', body: text('Deutscher Text') });
    flushMicrotasks();
    http.expectOne('/api/content/admin/media').flush([]);
    http.expectOne('/api/content/admin/articles/ru-id').flush({ ...draft, id: 'ru-id', language: 'ru', title: 'Заголовок', body: text('Русский текст') });
    flushMicrotasks();
    fixture.detectChanges();
    expect(fixture.componentInstance.article!.id).toBe('de-id');
    expect(fixture.componentInstance.editor!.getText()).toContain('Deutscher Text');
    expect(fixture.componentInstance.editor!.isEditable).toBeTrue();
    expect(fixture.nativeElement.querySelector('fieldset').disabled).toBeFalse();
    expect(fixture.nativeElement.querySelector('a.language[aria-current]').textContent).toContain('Deutsch');
    tick(1200);
    http.expectNone(request => request.method === 'PUT');
  }));

  it('opens a remaining language after deleting a version, with a working editor', fakeAsync(() => {
    draft.translations = [version('draft-id', 'en'), version('ru-id', 'ru')];
    load();
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.callFake(async commands => {
      fixture.detectChanges();
      params.next(convertToParamMap({ id: commands[1] }));
      return true;
    });
    spyOn(window, 'confirm').and.returnValue(true);
    const button = fixture.nativeElement.querySelector('.delete-article');
    expect(button.textContent).toContain('Delete version: English');
    button.click();
    http.expectOne(endpoint + '?revision=1').flush(null);
    flushMicrotasks();
    expect(navigate).toHaveBeenCalledWith(['/admin/publications', 'ru-id']);
    http.expectOne('/api/content/admin/articles/ru-id').flush({ ...draft, id: 'ru-id', language: 'ru', translations: [version('ru-id', 'ru')], body: text('Русский текст') });
    flushMicrotasks();
    http.expectOne('/api/content/admin/media').flush([]);
    fixture.detectChanges(); flushMicrotasks(); fixture.detectChanges(); tick(0);
    expect(fixture.nativeElement.querySelector('[contenteditable="true"]').textContent).toContain('Русский текст');
    expect(fixture.nativeElement.querySelector('.delete-article').textContent).toContain('Delete article');
    tick(1200);
  }));

  it('mounts the writing surface after the delayed draft response and restores its body', fakeAsync(() => {
    expect(fixture.componentInstance.editor).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Loading editor');
    load();
    expect(fixture.componentInstance.editorReady).toBeTrue();
    expect(fixture.nativeElement.querySelector('[contenteditable="true"]').textContent).toContain('Existing draft text');
    expect(fixture.componentInstance.saveState).toBe('Saved');
    http.expectNone(request => request.method === 'PUT');
  }));

  it('autosaves typed text and restores the saved document on reopening', fakeAsync(() => {
    load();
    fixture.componentInstance.editor!.commands.insertContent(' New paragraph');
    tick(1199);
    http.expectNone(request => request.method === 'PUT');
    tick(1);
    const save = http.expectOne(endpoint);
    expect(save.request.method).toBe('PUT');
    expect(JSON.stringify(save.request.body.body)).toContain('New paragraph');
    expect(save.request.body.revision).toBe(1);
    draft = { ...draft, ...save.request.body, revision: 2 };
    save.flush(draft);
    flushMicrotasks();
    expect(fixture.componentInstance.saveState).toBe('Saved');
    fixture.destroy();
    fixture = TestBed.createComponent(ArticleEditorComponent);
    fixture.detectChanges();
    load();
    expect(fixture.componentInstance.editor!.getText()).toContain('New paragraph');
  }));

  it('saves edits made during an in-flight save using the returned revision', fakeAsync(() => {
    load();
    const component = fixture.componentInstance;
    component.editor!.commands.insertContent(' First edit');
    let result: boolean | undefined;
    void component.flush().then(value => result = value);
    const first = http.expectOne(endpoint);
    component.editor!.commands.insertContent(' Second edit');
    first.flush({ ...draft, revision: 2 });
    flushMicrotasks();
    const second = http.expectOne(endpoint);
    expect(second.request.body.revision).toBe(2);
    expect(JSON.stringify(second.request.body.body)).toContain('Second edit');
    second.flush({ ...draft, revision: 3 });
    flushMicrotasks();
    expect(result).toBeTrue();
    expect(component.article!.revision).toBe(3);
    tick(1200);
    http.expectNone(request => request.method === 'PUT');
  }));

  it('keeps unsaved text after a failed save and allows retry before leaving', fakeAsync(() => {
    load();
    const component = fixture.componentInstance;
    component.editor!.commands.insertContent(' Keep my text');
    let result: boolean | undefined;
    void component.flush().then(value => result = value);
    http.expectOne(endpoint).flush('Article URL is already in use.', { status: 409, statusText: 'Conflict' });
    flushMicrotasks();
    expect(result).toBeFalse();
    expect(component.error).toBe('Article URL is already in use.');
    expect(component.editor!.getText()).toContain('Keep my text');
    const event = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
    component.beforeUnload(event);
    expect(event.defaultPrevented).toBeTrue();
    void component.flush().then(value => result = value);
    const retry = http.expectOne(endpoint);
    expect(JSON.stringify(retry.request.body.body)).toContain('Keep my text');
    retry.flush({ ...draft, revision: 2 });
    flushMicrotasks();
    expect(result).toBeTrue();
    expect(component.error).toBe('');
    tick(1200);
  }));

  it('waits for the current draft save before opening preview', fakeAsync(() => {
    load();
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    fixture.componentInstance.editor!.commands.insertContent(' Preview this');
    void fixture.componentInstance.preview();
    expect(navigate).not.toHaveBeenCalled();
    http.expectOne(endpoint).flush({ ...draft, revision: 2 });
    flushMicrotasks();
    expect(navigate).toHaveBeenCalledWith(['/admin/publications', draft.id, 'preview']);
    tick(1200);
  }));

  it('preserves uploaded image references and never saves an empty body during hydration', fakeAsync(() => {
    const id = '11111111-1111-1111-1111-111111111111';
    draft.body.content!.push({ type: 'image', attrs: { src: `/content/media/${id}`, alt: 'Cover' } });
    http.expectOne(endpoint).flush(draft);
    flushMicrotasks();
    http.expectOne('/api/content/admin/media').flush([]);
    fixture.detectChanges();
    flushMicrotasks();
    expect(fixture.componentInstance.editorReady).toBeFalse();
    fixture.componentInstance.article!.title = 'Changed title';
    fixture.componentInstance.titleChanged();
    void fixture.componentInstance.flush();
    flushMicrotasks();
    http.expectNone(request => request.method === 'PUT');
    http.expectOne(`/api/content/media/${id}`).flush(new Blob(['image'], { type: 'image/png' }));
    flushMicrotasks();
    fixture.detectChanges();
    expect(fixture.componentInstance.editorReady).toBeTrue();
    void fixture.componentInstance.flush();
    const save = http.expectOne(endpoint);
    expect(JSON.stringify(save.request.body.body)).toContain(`/content/media/${id}`);
    expect(JSON.stringify(save.request.body.body)).not.toContain('blob:');
    expect(JSON.stringify(save.request.body.body)).toContain('Existing draft text');
    save.flush({ ...draft, revision: 2 });
    flushMicrotasks();
    tick(1200);
  }));

  it('saves incomplete drafts and explains the missing publication requirements', fakeAsync(() => {
    draft.body = { type: 'doc', content: [] };
    load();
    const component = fixture.componentInstance;
    void component.publish();
    flushMicrotasks();
    expect(component.error).toContain('headline, cover image, article text');
    http.expectNone(request => request.method === 'POST');
    component.article!.title = 'A draft headline';
    component.titleChanged();
    void component.flush();
    const save = http.expectOne(endpoint);
    expect(save.request.body.summary).toBe('');
    save.flush({ ...draft, revision: 2 });
    flushMicrotasks();
    expect(component.saveState).toBe('Saved');
    tick(1200);
  }));

  it('shows a usable error and a way back when a draft cannot be loaded', fakeAsync(() => {
    http.expectOne(endpoint).flush('Not found', { status: 404, statusText: 'Not Found' });
    flushMicrotasks();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('Could not load this draft');
    expect(fixture.nativeElement.querySelector('a').getAttribute('href')).toBe('/admin/publications');
  }));

  for (const type of ['news', 'review'] as const) {
    it(`publishes a ${type} article without a summary`, fakeAsync(() => {
      draft = { ...draft, type, title: 'Article title', coverId: '11111111-1111-1111-1111-111111111111' };
      http.expectOne(endpoint).flush(structuredClone(draft));
      flushMicrotasks();
      http.expectOne(`/api/content/media/${draft.coverId}`).flush(new Blob(['image'], { type: 'image/png' }));
      flushMicrotasks();
      http.expectOne('/api/content/admin/media').flush([]);
      fixture.detectChanges();
      flushMicrotasks();
      fixture.detectChanges();
      tick(0);
      expect(fixture.componentInstance.publicationRequirements).toEqual([]);
      void fixture.componentInstance.publish();
      flushMicrotasks();
      const publish = http.expectOne(`${endpoint}/publish`);
      expect(publish.request.method).toBe('POST');
      expect(publish.request.body).toBe(1);
      publish.flush({ ...draft, revision: 2, publishedAt: '2026-10-02T00:00:00Z' });
      flushMicrotasks();
      expect(fixture.componentInstance.saveState).toBe('Published');
      expect(fixture.componentInstance.article!.summary).toBe('');
    }));
  }

  it('deletes a confirmed unused image and removes it from the library', fakeAsync(() => {
    load();
    spyOn(window, 'confirm').and.returnValue(true);
    const asset = { id: 'unused', fileName: 'image.webp', contentType: 'image/webp', size: 10, createdAt: '' };
    const component = fixture.componentInstance;
    component.media = [asset];
    void component.deleteMedia(asset);
    flushMicrotasks();
    const request = http.expectOne('/api/content/admin/media/unused');
    expect(request.request.method).toBe('DELETE');
    request.flush(null);
    flushMicrotasks();
    expect(component.media).toEqual([]);
    expect(component.busy).toBeFalse();
  }));

  it('inserts a YouTube video through the toolbar, autosaves and restores it on reopening', fakeAsync(() => {
    load();
    fixture.nativeElement.querySelector('[title="Insert YouTube video"]').click();
    fixture.detectChanges();
    tick(0);
    const input = fixture.nativeElement.querySelector('[aria-label="YouTube video URL"]');
    input.value = 'https://youtu.be/dQw4w9WgXcQ?si=shared';
    input.dispatchEvent(new Event('input'));
    fixture.nativeElement.querySelector('#youtube-form').dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(fixture.componentInstance.youtubeOpen).toBeFalse();
    expect(fixture.nativeElement.querySelector('.writing-surface iframe').getAttribute('src'))
      .toBe('https://www.youtube.com/embed/dQw4w9WgXcQ');
    tick(1200);
    const save = http.expectOne(endpoint);
    expect(save.request.body.body.content).toContain({ type: 'youtube', attrs: { videoId: 'dQw4w9WgXcQ' } });
    draft = { ...draft, ...save.request.body, revision: 2 };
    save.flush(draft);
    flushMicrotasks();
    fixture.destroy();
    fixture = TestBed.createComponent(ArticleEditorComponent);
    fixture.detectChanges();
    load();
    expect(fixture.componentInstance.editor!.getJSON().content)
      .toContain(jasmine.objectContaining({ type: 'youtube', attrs: { videoId: 'dQw4w9WgXcQ' } }));
    const component = fixture.componentInstance;
    // Select the actual video node and delete it with the editor's standard command.
    let position = 0;
    component.editor!.state.doc.forEach((node, offset) => { if (node.type.name === 'youtube') position = offset; });
    component.editor!.commands.setNodeSelection(position);
    component.editor!.commands.deleteSelection();
    expect(component.editor!.getJSON().content?.some(node => node.type === 'youtube')).toBeFalse();
    expect(component.editor!.getText()).toContain('Existing draft text');
    void component.flush();
    http.expectOne(endpoint).flush({ ...draft, revision: 3 });
    flushMicrotasks();
    tick(1200);
  }));

  it('keeps the draft unchanged and explains an invalid YouTube URL', fakeAsync(() => {
    load();
    const component = fixture.componentInstance;
    const before = component.editor!.getJSON();
    component.youtubeOpen = true;
    component.youtubeUrl = 'https://example.com/watch?v=dQw4w9WgXcQ';
    component.insertYoutube();
    fixture.detectChanges();
    expect(component.youtubeError).toContain('valid YouTube video URL');
    expect(component.youtubeOpen).toBeTrue();
    expect(component.editor!.getJSON()).toEqual(before);
    tick(1200);
    http.expectNone(request => request.method === 'PUT');
  }));

  for (const position of [1, 10, 20]) {
    it(`preserves existing text when inserting a video at position ${position} and supports undo`, fakeAsync(() => {
      load();
      const component = fixture.componentInstance;
      const before = component.editor!.getJSON();
      tick(501);
      component.editor!.commands.setTextSelection(position);
      component.youtubeUrl = 'https://www.youtube.com/shorts/dQw4w9WgXcQ';
      component.insertYoutube();
      expect(component.editor!.getText({ blockSeparator: '' })).toBe('Existing draft text');
      expect(component.editor!.getJSON().content?.some(node => node.type === 'youtube')).toBeTrue();
      expect(component.editor!.commands.undo()).toBeTrue();
      expect(component.editor!.getJSON()).toEqual(before);
      void component.flush();
      http.expectOne(endpoint).flush({ ...draft, revision: 2 });
      flushMicrotasks();
      tick(1200);
    }));
  }

  it('keeps the image in the library when deletion is cancelled or rejected', fakeAsync(() => {
    load();
    const confirm = spyOn(window, 'confirm').and.returnValue(false);
    const asset = { id: 'used', fileName: 'image.webp', contentType: 'image/webp', size: 10, createdAt: '' };
    const component = fixture.componentInstance;
    component.media = [asset];
    void component.deleteMedia(asset);
    flushMicrotasks();
    http.expectNone(request => request.method === 'DELETE');
    confirm.and.returnValue(true);
    void component.deleteMedia(asset);
    flushMicrotasks();
    http.expectOne('/api/content/admin/media/used').flush('This image is used in an article.', { status: 409, statusText: 'Conflict' });
    flushMicrotasks();
    expect(component.media).toEqual([asset]);
    expect(component.error).toBe('This image is used in an article.');
    expect(component.busy).toBeFalse();
  }));

  it('saves pending image references before checking whether deletion is allowed', fakeAsync(() => {
    load();
    spyOn(window, 'confirm').and.returnValue(true);
    const component = fixture.componentInstance;
    const asset = { id: 'used', fileName: 'image.webp', contentType: 'image/webp', size: 10, createdAt: '' };
    component.article!.coverId = asset.id;
    component.changed();
    void component.deleteMedia(asset);
    http.expectNone(request => request.method === 'DELETE');
    const save = http.expectOne(endpoint);
    expect(save.request.body.coverId).toBe(asset.id);
    save.flush({ ...draft, revision: 2 });
    flushMicrotasks();
    http.expectOne('/api/content/admin/media/used').flush('Image in use', { status: 409, statusText: 'Conflict' });
    flushMicrotasks();
    expect(component.error).toBe('Image in use');
    tick(1200);
  }));
});
