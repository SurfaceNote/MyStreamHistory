import { Component, ElementRef, Input, OnChanges, OnDestroy, ViewChild } from '@angular/core';
import { Chart, Plugin, registerables } from 'chart.js';
Chart.register(...registerables);

export interface TimePoint { timestamp: number; value: number | null; }
export interface TimeSeries { label: string; color: string; points: TimePoint[]; }

/** One evenly spaced axis for all series, so that a missing scrape stays visible as a gap. */
export function timeGrid(series: TimeSeries[]): number[] {
  const known = [...new Set(series.flatMap(item => item.points.map(point => point.timestamp)))].sort((a, b) => a - b);
  if (known.length < 2) return known;
  const step = Math.min(...known.slice(1).map((time, index) => time - known[index]));
  return Array.from({ length: Math.round((known[known.length - 1] - known[0]) / step) + 1 }, (_, index) => known[0] + index * step);
}

const crosshair: Plugin<'line'> = {
  id: 'crosshair',
  afterDatasetsDraw(chart) {
    const x = chart.tooltip?.getActiveElements()[0]?.element.x;
    if (x === undefined) return;
    const { ctx, chartArea } = chart;
    ctx.save(); ctx.strokeStyle = '#6b6878'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, chartArea.top); ctx.lineTo(x, chartArea.bottom); ctx.stroke(); ctx.restore();
  }
};

@Component({
  selector: 'admin-time-chart',
  template: `<div class="chart-box"><canvas #canvas role="img" [attr.aria-label]="label"></canvas></div>`
})
export class TimeChartComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) label = '';
  @Input({ required: true }) series: TimeSeries[] = [];
  @Input() unit = '';
  @ViewChild('canvas', { static: true }) canvas!: ElementRef<HTMLCanvasElement>;
  private chart?: Chart<'line'>;

  ngOnChanges(): void {
    this.chart?.destroy();
    const grid = timeGrid(this.series);
    const longRange = grid.length > 1 && grid[grid.length - 1] - grid[0] > 86400;
    const time = (timestamp: number) => new Date(timestamp * 1000).toLocaleString('ru-RU', {
      ...(longRange ? { day: '2-digit', month: '2-digit' } as const : {}), hour: '2-digit', minute: '2-digit' });
    const text = '#aaa7b6';
    this.chart = new Chart(this.canvas.nativeElement, {
      type: 'line',
      data: {
        labels: grid.map(time),
        datasets: this.series.map(item => {
          const values = new Map(item.points.map(point => [Math.round(point.timestamp), point.value]));
          return { label: item.label, data: grid.map(timestamp => values.get(Math.round(timestamp)) ?? null),
            borderColor: item.color, backgroundColor: item.color, borderWidth: 2, borderJoinStyle: 'round' as const,
            pointRadius: 0, pointHoverRadius: 4, spanGaps: false };
        })
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          y: { beginAtZero: true, ticks: { color: text, maxTicksLimit: 6, callback: value => Number(value).toLocaleString('ru-RU') + this.unit }, grid: { color: '#32303d' }, border: { display: false } },
          x: { ticks: { color: text, maxTicksLimit: 6, maxRotation: 0 }, grid: { display: false }, border: { color: '#474552' } }
        },
        plugins: {
          legend: { display: this.series.length > 1, align: 'start', labels: { color: text, usePointStyle: true, pointStyle: 'line', pointStyleWidth: 18 } },
          tooltip: {
            itemSort: (a, b) => (b.parsed.y ?? 0) - (a.parsed.y ?? 0), usePointStyle: true,
            callbacks: {
              label: item => ` ${(item.parsed.y ?? 0).toLocaleString('ru-RU', { maximumFractionDigits: 1 })}${this.unit}  ${item.dataset.label}`,
              labelPointStyle: () => ({ pointStyle: 'line' as const, rotation: 0 })
            }
          }
        }
      },
      plugins: [crosshair]
    });
  }

  ngOnDestroy(): void { this.chart?.destroy(); }
}
