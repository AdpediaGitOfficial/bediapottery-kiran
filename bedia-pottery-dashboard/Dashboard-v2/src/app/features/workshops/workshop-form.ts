import { Component, HostListener, computed, inject, input, signal } from '@angular/core';
import { AbstractControl, FormArray, FormBuilder, FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzCheckboxModule } from 'ng-zorro-antd/checkbox';
import { NzDatePickerModule } from 'ng-zorro-antd/date-picker';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { NzTimePickerModule } from 'ng-zorro-antd/time-picker';
import { forkJoin } from 'rxjs';
import { Api } from '../../core/api/api';
import { Category, ClayType, Workshop, WorkshopPayload } from '../../core/api/models';
import { dateOnly } from '../../core/dates';
import { formatTime12, parseTimeString } from '../../core/time';
import { HasUnsavedChanges } from '../../core/unsaved-changes.guard';
import { isVideoUrl } from '../../shared/file-rules';
import { PageHeader } from '../../shared/page-header';
import { UploadButton } from '../../shared/upload-button';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const STEPS = [
  { title: 'Basics', caption: 'Name, category and copy' },
  { title: 'Media', caption: 'Banner, journey and gallery' },
  { title: 'Pricing', caption: 'Clay options and what is included' },
  { title: 'Schedule', caption: 'Slots, closures and extra detail' },
];

/** One thing the admin still has to fix, addressed to where it lives. */
interface Problem { step: number; where: string; field: string }

@Component({
  selector: 'app-workshop-form',
  imports: [
    ReactiveFormsModule, FormsModule, RouterLink, NzSelectModule, NzTimePickerModule, NzDatePickerModule, NzButtonModule, NzIconModule,
    NzCheckboxModule, NzNotificationModule, NzSkeletonModule, UploadButton, PageHeader,
  ],
  template: `
    <a class="back" routerLink="/workshops"><span nz-icon nzType="arrow-left" nzTheme="outline"></span>All workshops</a>
    <app-page-header [title]="isEdit() ? 'Edit workshop' : 'Add workshop'" [subtitle]="isEdit() ? currentTitle() : 'Four short steps. Nothing is saved until you press Save.'" />

    @if (loading()) {
      <div class="card"><nz-skeleton [nzActive]="true" [nzParagraph]="{ rows: 8 }" /></div>
    } @else if (loadFailed()) {
      <div class="card fail" role="alert"><strong>This workshop could not be loaded.</strong><span>Editing is disabled so a blank form can't overwrite the live workshop. <a routerLink="/workshops">Back to the list</a></span></div>
    } @else {
      <ol class="steps" aria-label="Form steps">
        @for (s of steps; track s.title; let i = $index) {
          <li><button type="button" class="step" [class.on]="step() === i" [class.done]="step() > i" [class.bad]="stepHasProblem(i)" (click)="goTo(i)" [attr.aria-current]="step() === i ? 'step' : null">
            <b>{{ i + 1 }}</b><span><strong>{{ s.title }}</strong><small>{{ s.caption }}</small></span></button></li>
        }
      </ol>

      @if (showProblems() && problems().length) {
        <div class="problems" role="alert">
          <strong>Please fix {{ problems().length }} thing{{ problems().length === 1 ? '' : 's' }} before saving</strong>
          <ul>@for (p of problems(); track $index) { <li><button type="button" (click)="goTo(p.step)">{{ p.where }}: {{ p.field }}</button></li> }</ul>
        </div>
      }

      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <!-- ============ 1. BASICS ============ -->
        <section class="card" [hidden]="step() !== 0">
          <div class="g2">
            <label class="f"><span class="l req">Workshop title</span>
              <input class="in" formControlName="title" placeholder="e.g. Wheel Throwing for Beginners" [class.bad]="bad('title')" />
              @if (bad('title')) { <em>Title is required</em> }</label>
            <div class="f"><span class="l req">Category</span>
              <nz-select formControlName="categoryId" nzPlaceHolder="Select category" [class.bad]="bad('categoryId')">
                @for (c of categories(); track c._id) { <nz-option [nzLabel]="c.title" [nzValue]="c._id" /> }
              </nz-select>
              @if (bad('categoryId')) { <em>Category is required</em> }</div>
          </div>
          <label class="f"><span class="l">Short description</span><input class="in" formControlName="shortDescription" placeholder="One line shown on workshop cards" /></label>
          <label class="f"><span class="l req">Description</span>
            <textarea class="in" rows="4" formControlName="description" placeholder="The main description on the workshop page" [class.bad]="bad('description')"></textarea>
            @if (bad('description')) { <em>Description is required</em> }</label>
          <label class="f"><span class="l">Overview</span><textarea class="in" rows="3" formControlName="overview" placeholder="Optional summary shown above the booking panel"></textarea></label>
          <div class="g2">
            <div class="f"><span class="l">Status</span>
              <div class="seg" role="radiogroup" aria-label="Status">
                <button type="button" role="radio" [attr.aria-checked]="form.value.isActive === true" [class.on]="form.value.isActive === true" (click)="setActive(true)">Active</button>
                <button type="button" role="radio" [attr.aria-checked]="form.value.isActive === false" [class.on]="form.value.isActive === false" (click)="setActive(false)">Inactive</button>
              </div></div>
            @if (showHomepage()) {
              <label class="f chk"><input type="checkbox" formControlName="showOnHomepage" /><span><strong>Show on homepage</strong><small>Only offered for categories that allow it.</small></span></label>
            }
          </div>
        </section>

        <!-- ============ 2. MEDIA ============ -->
        <section class="card" [hidden]="step() !== 1">
          <h3>Banner</h3><p class="hint">Shown at the top of the workshop page. Image up to 4 MB, or a video up to 50 MB.</p>
          @if (form.value.bannerImage; as banner) {
            <div class="prev">@if (video(banner)) { <video [src]="banner" controls preload="metadata"></video> } @else { <img [src]="banner" alt="Banner preview" /> }
              <button type="button" class="x" (click)="clearBanner()" aria-label="Remove banner"><span nz-icon nzType="close" nzTheme="outline"></span></button></div>
          }
          <app-upload-button [label]="form.value.bannerImage ? 'Replace banner' : 'Upload banner'" kind="media" accept="image/*,video/*" (uploaded)="onBanner($event)" (busyChange)="busy('banner', $event)" />

          <h3>Journey images</h3><p class="hint">The steps a guest goes through. Several images can be added at once.</p>
          <div class="tiles">
            @for (c of journey.controls; track c; let i = $index) {
              <div class="tile"><img [src]="c.value" alt="Journey image {{ i + 1 }}" /><button type="button" class="x" (click)="removeJourney(i)" [attr.aria-label]="'Remove journey image ' + (i + 1)"><span nz-icon nzType="close" nzTheme="outline"></span></button></div>
            }
          </div>
          <app-upload-button label="Add journey images" [multiple]="true" (uploaded)="onJourney($event)" (busyChange)="busy('journey', $event)" />

          <h3>Gallery</h3><p class="hint">Photos of the workshop. A caption is optional.</p>
          <div class="tiles">
            @for (g of images.controls; track g; let i = $index) {
              <div class="tile cap" [formGroup]="grp(g)"><img [src]="grp(g).value.image" alt="Gallery image {{ i + 1 }}" />
                <input class="in sm" formControlName="title" placeholder="Caption" [attr.aria-label]="'Caption for image ' + (i + 1)" />
                <button type="button" class="x" (click)="removeImage(i)" [attr.aria-label]="'Remove gallery image ' + (i + 1)"><span nz-icon nzType="close" nzTheme="outline"></span></button></div>
            }
          </div>
          <app-upload-button label="Add gallery images" [multiple]="true" (uploaded)="onImages($event)" (busyChange)="busy('images', $event)" />
        </section>

        <!-- ============ 3. PRICING ============ -->
        <section class="card" [hidden]="step() !== 2">
          <h3>Clay options</h3><p class="hint">One option per clay type. Title and price are required.</p>
          @for (o of options.controls; track o; let i = $index) {
            <div class="block" [formGroup]="grp(o)">
              <div class="bh"><b>Option {{ i + 1 }}</b><button type="button" class="rm" (click)="removeOption(i)"><span nz-icon nzType="delete" nzTheme="outline"></span>Remove</button></div>
              <div class="g4">
                <div class="f"><span class="l">Clay type</span>
                  <nz-select formControlName="clayType" nzPlaceHolder="Select clay type" nzAllowClear>
                    @for (c of clayTypes(); track c._id) { <nz-option [nzLabel]="c.title" [nzValue]="c._id" /> }
                  </nz-select></div>
                <label class="f"><span class="l req">Title</span><input class="in" formControlName="title" placeholder="Option title" [class.bad]="badC(o, 'title')" />@if (badC(o, 'title')) { <em>Title is required</em> }</label>
                <label class="f"><span class="l req">Price</span><input class="in" type="number" min="0" formControlName="price" placeholder="0" [class.bad]="badC(o, 'price')" />@if (badC(o, 'price')) { <em>Price is required</em> }</label>
                <div class="f"><span class="l">Currency</span>
                  <nz-select formControlName="currency"><nz-option nzLabel="AED" nzValue="AED" /><nz-option nzLabel="USD" nzValue="USD" /><nz-option nzLabel="EUR" nzValue="EUR" /><nz-option nzLabel="GBP" nzValue="GBP" /></nz-select></div>
              </div>
              <div class="g2">
                <label class="f"><span class="l">Price description</span><input class="in" formControlName="priceDescription" placeholder="e.g. per person" /></label>
                <label class="f"><span class="l">Description</span><textarea class="in" rows="2" formControlName="description" placeholder="What this option covers"></textarea></label>
              </div>
              <div class="f"><span class="l">Inclusions</span>
                @for (inc of inclusions(i).controls; track inc; let j = $index) {
                  <div class="line"><input class="in" [formControl]="ctl(inc)" placeholder="e.g. All materials" [attr.aria-label]="'Inclusion ' + (j + 1)" /><button type="button" class="rm" (click)="removeInclusion(i, j)" [attr.aria-label]="'Remove inclusion ' + (j + 1)"><span nz-icon nzType="close" nzTheme="outline"></span></button></div>
                }
                <button type="button" class="add" (click)="addInclusion(i)"><span nz-icon nzType="plus" nzTheme="outline"></span>Add inclusion</button></div>
              <div class="g3 media3">
                @for (m of optionMedia; track m.field) {
                  <div class="f"><span class="l">{{ m.label }}</span>
                    @if (grp(o).value[m.field]; as url) {
                      <div class="prev sm">@if (video(url)) { <video [src]="url" controls preload="metadata"></video> } @else { <img [src]="url" [alt]="m.label" /> }
                        <button type="button" class="x" (click)="clearOption(i, m.field)" [attr.aria-label]="'Remove ' + m.label"><span nz-icon nzType="close" nzTheme="outline"></span></button></div>
                    }
                    <app-upload-button [label]="grp(o).value[m.field] ? 'Replace' : 'Upload'" [kind]="m.kind" [accept]="m.accept" (uploaded)="onOptionMedia(i, m.field, $event)" (busyChange)="busy(m.field + '-' + i, $event)" /></div>
                }
              </div>
            </div>
          }
          <button type="button" class="add" (click)="addOption()"><span nz-icon nzType="plus" nzTheme="outline"></span>Add clay option</button>

          <h3>What the workshop includes</h3>
          @for (g of includes.controls; track g; let i = $index) {
            <div class="line" [formGroup]="grp(g)"><input class="in" formControlName="title" placeholder="e.g. Refreshments" [class.bad]="badC(g, 'title')" [attr.aria-label]="'Included item ' + (i + 1)" /><button type="button" class="rm" (click)="includes.removeAt(i)" [attr.aria-label]="'Remove included item ' + (i + 1)"><span nz-icon nzType="close" nzTheme="outline"></span></button></div>
          }
          <button type="button" class="add" (click)="addInclude()"><span nz-icon nzType="plus" nzTheme="outline"></span>Add item</button>
        </section>

        <!-- ============ 4. SCHEDULE ============ -->
        <section class="card" [hidden]="step() !== 3">
          <h3>Time slots</h3>
          @for (s of slots.controls; track s; let i = $index) {
            <div class="block" [formGroup]="grp(s)">
              <div class="bh"><b>Slot {{ i + 1 }}</b><button type="button" class="rm" (click)="slots.removeAt(i)"><span nz-icon nzType="delete" nzTheme="outline"></span>Remove</button></div>
              <div class="g4">
                <label class="f"><span class="l req">Label</span><input class="in" formControlName="label" placeholder="e.g. Morning" [class.bad]="badC(s, 'label')" />@if (badC(s, 'label')) { <em>Label is required</em> }</label>
                <div class="f"><span class="l req">Start</span><nz-time-picker formControlName="startTime" nzFormat="h:mm a" [nzUse12Hours]="true" />@if (badC(s, 'startTime')) { <em>Start time is required</em> }</div>
                <div class="f"><span class="l req">End</span><nz-time-picker formControlName="endTime" nzFormat="h:mm a" [nzUse12Hours]="true" />@if (badC(s, 'endTime')) { <em>End time is required</em> }</div>
                <label class="f"><span class="l">Capacity</span><input class="in" type="number" min="1" formControlName="capacity" /></label>
              </div>
            </div>
          }
          <button type="button" class="add" (click)="addSlot()"><span nz-icon nzType="plus" nzTheme="outline"></span>Add time slot</button>

          <h3>Closures</h3>
          <div class="f"><span class="l">Closed on specific dates</span>
            <div class="line"><nz-date-picker [ngModel]="closureDraft()" [ngModelOptions]="{ standalone: true }" (ngModelChange)="closureDraft.set($event)" nzPlaceHolder="Pick a date" />
              <button type="button" class="btn" (click)="addClosure()" [disabled]="!closureDraft()">Add date</button></div>
            <div class="chips">@for (d of closures(); track d) { <span class="chip">{{ d }}<button type="button" (click)="removeClosure(d)" [attr.aria-label]="'Remove ' + d"><span nz-icon nzType="close" nzTheme="outline"></span></button></span> }</div></div>
          <div class="f"><span class="l">Closed every week on</span>
            <div class="days">@for (d of weekdays; track d; let i = $index) { <label nz-checkbox [formControl]="ctl(days.at(i))">{{ d }}</label> }</div></div>

          <h3>More details</h3><p class="hint">Short notes with an optional icon, e.g. "What to wear".</p>
          @for (m of more.controls; track m; let i = $index) {
            <div class="block" [formGroup]="grp(m)">
              <div class="bh"><b>Detail {{ i + 1 }}</b><button type="button" class="rm" (click)="more.removeAt(i)"><span nz-icon nzType="delete" nzTheme="outline"></span>Remove</button></div>
              <div class="g3">
                <label class="f"><span class="l req">Title</span><input class="in" formControlName="title" placeholder="e.g. What to wear" [class.bad]="badC(m, 'title')" />@if (badC(m, 'title')) { <em>Title is required</em> }</label>
                <label class="f"><span class="l">Description</span><input class="in" formControlName="description" placeholder="Short explanation" /></label>
                <div class="f"><span class="l">Icon</span>
                  @if (grp(m).value.icon; as icon) { <div class="prev sm"><img [src]="icon" alt="Icon" /><button type="button" class="x" (click)="grp(m).patchValue({ icon: '' }); form.markAsDirty()" aria-label="Remove icon"><span nz-icon nzType="close" nzTheme="outline"></span></button></div> }
                  <app-upload-button [label]="grp(m).value.icon ? 'Replace' : 'Upload'" (uploaded)="grp(m).patchValue({ icon: $event[0] }); form.markAsDirty()" (busyChange)="busy('icon-' + i, $event)" /></div>
              </div>
            </div>
          }
          <button type="button" class="add" (click)="addMore()"><span nz-icon nzType="plus" nzTheme="outline"></span>Add detail</button>
        </section>

        <footer class="bar">
          <button type="button" class="btn" (click)="goTo(step() - 1)" [disabled]="step() === 0">Previous</button>
          <span class="sp"></span>
          @if (anyBusy()) { <span class="hint">An upload is still finishing…</span> }
          @if (step() < 3) { <button type="button" class="btn" (click)="goTo(step() + 1)">Next</button> }
          <button type="submit" class="btn primary" [disabled]="submitting() || anyBusy()">{{ submitting() ? 'Saving…' : isEdit() ? 'Save changes' : 'Create workshop' }}</button>
        </footer>
      </form>
    }
  `,
  styles: `
    .back { display: inline-flex; gap: 6px; align-items: center; margin-bottom: 8px; color: var(--bp-ink-2); text-decoration: none; font-size: 13px; } .back:hover { color: var(--bp-brand); }
    .card { background: var(--bp-surface); border: 1px solid var(--bp-line); border-radius: var(--bp-radius); box-shadow: var(--bp-shadow); padding: 22px; margin-bottom: 14px; }
    .card.fail { display: flex; flex-direction: column; gap: 4px; border-color: var(--bp-bad); color: #8c2a24; }
    .steps { list-style: none; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin: 0 0 14px; padding: 0; }
    .step { display: flex; gap: 10px; align-items: center; width: 100%; padding: 10px 12px; border: 1px solid var(--bp-line); border-radius: 10px; background: var(--bp-surface); text-align: left; cursor: pointer; font: inherit; color: inherit; }
    .step b { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--bp-bg); font-size: 12px; flex: none; }
    .step span { display: flex; flex-direction: column; min-width: 0; } .step small { color: var(--bp-muted); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .step.on { border-color: var(--bp-brand); box-shadow: 0 0 0 3px rgba(8, 70, 61, .12); } .step.on b, .step.done b { background: var(--bp-brand); color: #fff; } .step.bad { border-color: var(--bp-bad); } .step.bad b { background: var(--bp-bad); color: #fff; }
    .problems { background: var(--bp-bad-soft); color: #8c2a24; border-radius: 10px; padding: 12px 16px; margin-bottom: 14px; } .problems ul { margin: 6px 0 0; padding-left: 18px; }
    .problems button { border: 0; background: none; color: inherit; text-decoration: underline; cursor: pointer; font: inherit; padding: 0; }
    h3 { margin: 22px 0 4px; font-size: 15px; font-weight: 600; } h3:first-child { margin-top: 0; } .hint { margin: 0 0 10px; color: var(--bp-muted); font-size: 12.5px; }
    .g2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; } .g3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; } .g4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
    .f { display: flex; flex-direction: column; gap: 5px; margin-bottom: 12px; min-width: 0; } .l { font-size: 13px; font-weight: 550; } .l.req::after { content: ' *'; color: var(--bp-bad); }
    .in { width: 100%; min-height: 38px; padding: 7px 11px; border: 1px solid var(--bp-line-strong); border-radius: 8px; background: #fff; font: inherit; color: var(--bp-ink); } .in.sm { min-height: 32px; padding: 4px 9px; }
    .in:focus { outline: 0; border-color: var(--bp-brand); box-shadow: 0 0 0 3px rgba(8, 70, 61, .16); } .in.bad, .bad { border-color: var(--bp-bad) !important; }
    em { color: var(--bp-bad); font-size: 12px; font-style: normal; }
    nz-select, nz-time-picker, nz-date-picker { width: 100%; }
    .seg { display: inline-flex; border: 1px solid var(--bp-line-strong); border-radius: 9px; overflow: hidden; align-self: flex-start; } .seg button { border: 0; background: #fff; padding: 8px 18px; cursor: pointer; font: inherit; color: var(--bp-ink-2); } .seg button.on { background: var(--bp-brand); color: #fff; }
    .chk { flex-direction: row; align-items: flex-start; gap: 10px; padding-top: 22px; } .chk span { display: flex; flex-direction: column; } .chk small { color: var(--bp-muted); font-weight: 400; }
    .block { border: 1px solid var(--bp-line); border-radius: 12px; padding: 14px 16px 4px; margin-bottom: 12px; background: #fcfdfc; } .bh { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
    .rm { display: inline-flex; gap: 6px; align-items: center; border: 0; background: none; color: var(--bp-bad); cursor: pointer; font: inherit; font-size: 13px; padding: 4px 6px; border-radius: 6px; } .rm:hover { background: var(--bp-bad-soft); }
    .add { display: inline-flex; gap: 6px; align-items: center; height: 36px; padding: 0 14px; border: 1px dashed var(--bp-line-strong); border-radius: 9px; background: transparent; color: var(--bp-ink-2); cursor: pointer; font: inherit; font-size: 13px; margin: 4px 0 8px; } .add:hover { border-color: var(--bp-brand); color: var(--bp-brand); }
    .line { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
    .prev { position: relative; display: block; width: fit-content; align-self: flex-start; margin-bottom: 10px; max-width: 100%; } .prev img, .prev video { display: block; max-width: 360px; max-height: 200px; border-radius: 10px; border: 1px solid var(--bp-line); } .prev.sm img, .prev.sm video { max-width: 140px; max-height: 90px; }
    .x { position: absolute; top: -8px; right: -8px; display: grid; place-items: center; width: 24px; height: 24px; border: 0; border-radius: 50%; background: var(--bp-ink); color: #fff; cursor: pointer; font-size: 11px; }
    .tiles { display: flex; flex-wrap: wrap; gap: 14px; margin-bottom: 10px; } .tile { position: relative; width: 150px; } .tile img { width: 150px; height: 100px; object-fit: cover; border-radius: 10px; border: 1px solid var(--bp-line); display: block; margin-bottom: 6px; }
    .days { display: flex; flex-wrap: wrap; gap: 10px 18px; } .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 4px 3px 10px; border-radius: 99px; background: var(--bp-brand-soft); color: var(--bp-brand); font-size: 12.5px; } .chip button { border: 0; background: none; color: inherit; cursor: pointer; display: grid; place-items: center; padding: 3px; }
    .bar { position: sticky; bottom: 0; display: flex; gap: 10px; align-items: center; padding: 12px 16px; background: rgba(255, 255, 255, .94); backdrop-filter: blur(8px); border: 1px solid var(--bp-line); border-radius: var(--bp-radius); box-shadow: 0 -4px 18px rgba(10, 24, 20, .06); } .sp { flex: 1; }
    .btn { height: 38px; padding: 0 18px; border: 1px solid var(--bp-line-strong); border-radius: 9px; background: #fff; color: var(--bp-ink); cursor: pointer; font: inherit; font-weight: 500; } .btn:hover:not(:disabled) { border-color: var(--bp-brand); color: var(--bp-brand); }
    .btn.primary { background: var(--bp-brand); border-color: var(--bp-brand); color: #fff; } .btn.primary:hover:not(:disabled) { background: var(--bp-brand-strong); color: #fff; } .btn:disabled { opacity: .55; cursor: not-allowed; }
    @media (max-width: 900px) { .g2, .g3, .g4 { grid-template-columns: 1fr; } .steps { grid-template-columns: repeat(2, 1fr); } }
  `,
})
export class WorkshopForm implements HasUnsavedChanges {
  private readonly api = inject(Api);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly notify = inject(NzNotificationService);

  /** Route parameter (`/workshops/:id/edit`); absent when creating. */
  readonly id = input<string>();
  protected readonly isEdit = computed(() => !!this.id());

  protected readonly steps = STEPS;
  protected readonly weekdays = WEEKDAYS;
  protected readonly video = isVideoUrl;
  protected readonly optionMedia = [
    { field: 'image', label: 'Option image', kind: 'image' as const, accept: 'image/*' },
    { field: 'clayTypeThumbnail', label: 'Clay thumbnail', kind: 'image' as const, accept: 'image/*' },
    { field: 'clayTypeVideo', label: 'Clay video', kind: 'media' as const, accept: 'video/*' },
  ];

  protected readonly step = signal(0);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly submitting = signal(false);
  protected readonly categories = signal<Category[]>([]);
  protected readonly clayTypes = signal<ClayType[]>([]);
  protected readonly showHomepage = signal(false);
  protected readonly problems = signal<Problem[]>([]);
  protected readonly showProblems = signal(false);
  protected readonly currentTitle = signal('');
  private readonly busyKeys = signal<ReadonlySet<string>>(new Set());
  protected readonly anyBusy = computed(() => this.busyKeys().size > 0);
  private savedCleanly = false;

  protected readonly form = this.fb.group({
    title: ['', Validators.required],
    categoryId: ['', Validators.required],
    shortDescription: [''],
    description: ['', Validators.required],
    overview: [''],
    bannerImage: [''],
    journeyImage: this.fb.array<FormControl<string>>([]),
    images: this.fb.array<FormGroup>([]),
    defaultSlots: this.fb.array<FormGroup>([]),
    options: this.fb.array<FormGroup>([]),
    nonAvailabilityDates: this.fb.control<string[]>([]),
    nonAvailabilityDays: this.fb.array(WEEKDAYS.map(() => this.fb.control(false))),
    isActive: [true],
    showOnHomepage: [false],
    includes: this.fb.array<FormGroup>([]),
    moreDetails: this.fb.array<FormGroup>([]),
  });

  protected get journey() { return this.form.controls.journeyImage; }
  protected get images() { return this.form.controls.images; }
  protected get slots() { return this.form.controls.defaultSlots; }
  protected get options() { return this.form.controls.options; }
  protected get includes() { return this.form.controls.includes; }
  protected get more() { return this.form.controls.moreDetails; }
  protected get days() { return this.form.controls.nonAvailabilityDays; }
  protected readonly closureDraft = signal<Date | null>(null);
  protected readonly closures = signal<string[]>([]);

  constructor() {
    // Showing "show on homepage" depends on the chosen category.
    this.form.controls.categoryId.valueChanges.subscribe((id) => {
      const cat = this.categories().find((c) => c._id === id);
      if (cat?.showOnHomepage === true) this.showHomepage.set(true);
      else { this.showHomepage.set(false); this.form.patchValue({ showOnHomepage: false }, { emitEvent: false }); }
    });

    queueMicrotask(() => this.load());
  }

  /* ---------- load ---------- */

  private load(): void {
    forkJoin({ cats: this.api.categories(), clays: this.api.clayTypes() }).subscribe({
      next: ({ cats, clays }) => {
        this.categories.set(cats.result?.categories ?? []);
        this.clayTypes.set(clays.result?.clayTypes ?? []);
        const id = this.id();
        if (!id) return this.loading.set(false);
        this.api.workshop(id).subscribe({
          next: (r) => {
            if (!r.result) return this.fail('Workshop not found');
            this.patch(r.result);
            this.form.markAsPristine(); // loading is not the admin's own input, so it must not arm the guard
            this.loading.set(false);
          },
          error: () => this.fail('Could not load this workshop'),
        });
      },
      // A failed load must never leave an editable blank form that could overwrite a live workshop.
      error: () => { this.notify.error('Error', 'Could not load categories or clay types'); if (this.id()) this.fail(); else this.loading.set(false); },
    });
  }

  private fail(message?: string): void {
    if (message) this.notify.error('Error', message);
    this.loadFailed.set(true);
    this.loading.set(false);
  }

  private patch(w: Workshop): void {
    this.currentTitle.set(w.title);
    const catId = w.categoryId && typeof w.categoryId === 'object' ? w.categoryId._id : (w.categoryId ?? '');
    this.form.patchValue({
      title: w.title, categoryId: catId, shortDescription: w.shortDescription ?? '', description: w.description ?? '', overview: w.overview ?? '',
      isActive: w.isActive, showOnHomepage: w.showOnHomepage ?? false, bannerImage: w.bannerImage ?? '',
    });
    (w.journeyImage ?? []).forEach((u) => this.journey.push(this.fb.nonNullable.control(u)));
    (w.defaultSlots ?? []).forEach((s) => this.slots.push(this.slotGroup(s.label, parseTimeString(s.startTime), parseTimeString(s.endTime), s.capacity ?? 12)));
    (w.options ?? []).forEach((o) => this.options.push(this.optionGroup({
      clayType: o.clayTypeId ?? null, title: o.title, price: o.price, currency: o.currency, priceDescription: o.priceDescription ?? '', description: o.description ?? '',
      inclusions: o.inclusions ?? [], image: o.image ?? '', clayTypeThumbnail: o.clayTypethumbnailImage ?? '', clayTypeVideo: o.clayTypeVideo ?? '',
    })));
    (w.includes ?? []).forEach((i) => this.includes.push(this.fb.group({ title: [i.title, Validators.required] })));
    (w.images ?? []).forEach((i) => this.images.push(this.fb.group({ image: [i.image], title: [i.title ?? ''] })));
    this.days.controls.forEach((c, i) => c.setValue(!!w.nonAvailabilityDays?.includes(WEEKDAYS[i])));
    (w.moreDetails ?? []).forEach((m) => this.more.push(this.fb.group({ title: [m.title, Validators.required], icon: [m.icon ?? ''], description: [m.description ?? ''] })));
    this.closures.set([...(w.nonAvailabilityDates ?? []).map((d) => dateOnly(d))].sort());
  }

  /* ---------- row builders ---------- */

  private slotGroup(label = '', start: Date | null = null, end: Date | null = null, capacity = 12): FormGroup {
    return this.fb.group({ label: [label, Validators.required], startTime: [start, Validators.required], endTime: [end, Validators.required], capacity: [capacity] });
  }

  private optionGroup(seed: Partial<Record<string, unknown>> = {}): FormGroup {
    const group = this.fb.group({
      clayType: [(seed['clayType'] as string | null) ?? null],
      title: [(seed['title'] as string) ?? '', Validators.required],
      price: [(seed['price'] as number | null) ?? null, Validators.required],
      currency: [(seed['currency'] as string) ?? 'AED'],
      priceDescription: [(seed['priceDescription'] as string) ?? ''],
      description: [(seed['description'] as string) ?? ''],
      inclusions: this.fb.array(((seed['inclusions'] as string[]) ?? []).map((i) => this.fb.control(i, Validators.required))),
      image: [(seed['image'] as string) ?? ''],
      clayTypeThumbnail: [(seed['clayTypeThumbnail'] as string) ?? ''],
      clayTypeVideo: [(seed['clayTypeVideo'] as string) ?? ''],
    });
    // Picking a clay type fills a blank title (never overwrites what the admin typed).
    group.controls.clayType.valueChanges.subscribe((id) => {
      const clay = this.clayTypes().find((c) => String(c._id) === String(id));
      if (clay && !String(group.controls.title.value ?? '').trim()) group.controls.title.setValue(clay.title);
    });
    return group;
  }

  protected addSlot(): void { this.slots.push(this.slotGroup()); }
  protected addOption(): void { this.options.push(this.optionGroup()); }
  protected removeOption(i: number): void { this.options.removeAt(i); }
  protected inclusions(i: number): FormArray<FormControl<string | null>> { return this.options.at(i).get('inclusions') as FormArray<FormControl<string | null>>; }
  protected addInclusion(i: number): void { this.inclusions(i).push(this.fb.control('', Validators.required)); }
  protected removeInclusion(i: number, j: number): void { this.inclusions(i).removeAt(j); }
  protected addInclude(): void { this.includes.push(this.fb.group({ title: ['', Validators.required] })); }
  protected addMore(): void { this.more.push(this.fb.group({ title: ['', Validators.required], icon: [''], description: [''] })); }
  protected setActive(v: boolean): void { this.form.controls.isActive.setValue(v); this.form.markAsDirty(); }

  protected addClosure(): void {
    const d = this.closureDraft();
    if (!d) return;
    const day = dateOnly(d);
    if (!this.closures().includes(day)) this.closures.update((l) => [...l, day].sort());
    this.closureDraft.set(null);
    this.form.markAsDirty();
  }
  protected removeClosure(day: string): void { this.closures.update((l) => l.filter((d) => d !== day)); this.form.markAsDirty(); }

  /* ---------- uploads ---------- */

  protected busy(key: string, on: boolean): void {
    this.busyKeys.update((s) => { const n = new Set(s); if (on) n.add(key); else n.delete(key); return n; });
  }
  protected onBanner(urls: string[]): void { this.form.controls.bannerImage.setValue(urls[0]); this.form.markAsDirty(); }
  protected clearBanner(): void { this.form.controls.bannerImage.setValue(''); this.form.markAsDirty(); }
  protected onJourney(urls: string[]): void { urls.forEach((u) => this.journey.push(this.fb.nonNullable.control(u))); this.form.markAsDirty(); }
  protected removeJourney(i: number): void { this.journey.removeAt(i); this.form.markAsDirty(); }
  protected onImages(urls: string[]): void { urls.forEach((u) => this.images.push(this.fb.group({ image: [u], title: [''] }))); this.form.markAsDirty(); }
  protected removeImage(i: number): void { this.images.removeAt(i); this.form.markAsDirty(); }
  protected onOptionMedia(i: number, field: string, urls: string[]): void { this.options.at(i).get(field)?.setValue(urls[0]); this.form.markAsDirty(); }
  protected clearOption(i: number, field: string): void { this.options.at(i).get(field)?.setValue(''); this.form.markAsDirty(); }

  /* ---------- template helpers ---------- */

  protected grp(c: AbstractControl): FormGroup { return c as FormGroup; }
  protected ctl(c: AbstractControl | null): FormControl { return c as FormControl; }
  protected bad(name: string): boolean { const c = this.form.get(name); return !!c && c.invalid && (c.touched || c.dirty || this.showProblems()); }
  protected badC(g: AbstractControl, name: string): boolean { const c = g.get(name); return !!c && c.invalid && (c.touched || c.dirty || this.showProblems()); }

  /* ---------- wizard ---------- */

  protected goTo(i: number): void {
    this.step.set(Math.max(0, Math.min(STEPS.length - 1, i)));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  protected stepHasProblem(i: number): boolean { return this.showProblems() && this.problems().some((p) => p.step === i); }

  /** Names every unmet requirement in the admin's own terms (several required controls live in repeat blocks with no inline tip). */
  private collectProblems(): Problem[] {
    const found: Problem[] = [];
    const add = (step: number, where: string, field: string) => found.push({ step, where, field });
    for (const [name, label] of [['title', 'Workshop title'], ['categoryId', 'Category'], ['description', 'Description']] as const) {
      if (this.form.get(name)?.invalid) add(0, 'Basics', label);
    }
    this.slots.controls.forEach((s, i) => {
      for (const [k, l] of [['label', 'Label'], ['startTime', 'Start time'], ['endTime', 'End time']] as const) if (s.get(k)?.invalid) add(3, `Time slot ${i + 1}`, l);
    });
    this.options.controls.forEach((o, i) => {
      if (o.get('title')?.invalid) add(2, `Pricing option ${i + 1}`, 'Title');
      if (o.get('price')?.invalid) add(2, `Pricing option ${i + 1}`, 'Price');
      this.inclusions(i).controls.forEach((inc, j) => inc.invalid && add(2, `Pricing option ${i + 1}`, `Inclusion ${j + 1}`));
    });
    this.includes.controls.forEach((c, i) => c.get('title')?.invalid && add(2, 'Workshop includes', `Item ${i + 1}`));
    this.more.controls.forEach((c, i) => c.get('title')?.invalid && add(3, 'More details', `Item ${i + 1} title`));
    return found;
  }

  /* ---------- unsaved-changes contract ---------- */

  canLeave(): boolean { return this.savedCleanly || this.submitting() || !this.form.dirty; }
  unsavedChangesMessage(): string { return this.isEdit() ? 'This workshop has unsaved edits. Leave and discard them?' : 'This workshop has not been saved yet. Leave and discard it?'; }

  @HostListener('window:beforeunload', ['$event'])
  protected onBeforeUnload(e: BeforeUnloadEvent): void { if (!this.canLeave()) { e.preventDefault(); e.returnValue = true; } }

  /* ---------- submit (payload identical to the legacy form) ---------- */

  private buildPayload(): WorkshopPayload {
    const v = this.form.value as any;
    const payload: any = {
      title: v.title, categoryId: v.categoryId, shortDescription: v.shortDescription, description: v.description, overview: v.overview,
      isActive: v.isActive, showOnHomepage: v.showOnHomepage, includes: v.includes, bannerImage: v.bannerImage || '', journeyImage: v.journeyImage || [],
      images: (v.images || []).map((i: any) => ({ image: i.image, title: i.title })),
      options: (v.options || []).map((o: any) => ({
        clayTypeId: o.clayType, title: o.title, price: o.price, currency: o.currency, priceDescription: o.priceDescription, description: o.description,
        inclusions: o.inclusions, image: o.image || '', clayTypethumbnailImage: o.clayTypeThumbnail || '', clayTypeVideo: o.clayTypeVideo || '',
      })),
      defaultSlots: (v.defaultSlots || []).map((s: any) => ({ ...s, startTime: formatTime12(s.startTime), endTime: formatTime12(s.endTime) })),
      nonAvailabilityDays: (v.nonAvailabilityDays || []).map((on: boolean, i: number) => (on ? WEEKDAYS[i] : null)).filter((d: string | null) => d !== null),
      nonAvailabilityDates: this.closures(),
      moreDetails: (v.moreDetails || []).map((m: any) => ({ title: m.title, icon: m.icon || '', description: m.description })),
    };
    if (!this.showHomepage()) delete payload.showOnHomepage;
    return payload as WorkshopPayload;
  }

  protected submit(): void {
    if (this.submitting()) return;
    if (this.anyBusy()) return void this.notify.info('Please wait', 'An upload is still finishing.');

    const problems = this.collectProblems();
    this.problems.set(problems);
    if (problems.length) {
      this.showProblems.set(true);
      this.form.markAllAsTouched();
      this.goTo(problems[0].step);
      return;
    }
    this.showProblems.set(false);
    this.submitting.set(true);

    const id = this.id();
    const request = id ? this.api.updateWorkshop(id, this.buildPayload()) : this.api.createWorkshop(this.buildPayload());
    request.subscribe({
      next: () => {
        this.submitting.set(false);
        this.savedCleanly = true;
        this.form.markAsPristine();
        this.notify.success('Success', id ? 'Workshop updated successfully' : 'Workshop created successfully');
        void this.router.navigate(['/workshops']);
      },
      error: (err) => {
        this.submitting.set(false);
        this.notify.error('Error', err?.error?.message || (id ? 'Failed to update workshop' : 'Failed to create workshop'));
      },
    });
  }
}
