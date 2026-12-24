import { describe, expect, it } from 'vitest';
import { eventDayMinutes, eventTimeRange, getEventOccurrence, googleMapsUrl } from './calendar';

const event = { startDate: '2026-12-21T23:00', endDate: '2026-12-23T01:00', recurring: null };

describe('calendar', () => {
  it('creates safe Google Maps links for addresses and preserves Maps links', () => {
    expect(googleMapsUrl('  12 Nguyễn Trãi, Hà Nội  ')).toBe('https://www.google.com/maps/search/?api=1&query=12%20Nguy%E1%BB%85n%20Tr%C3%A3i%2C%20H%C3%A0%20N%E1%BB%99i');
    expect(googleMapsUrl('21.0278,105.8342')).toBe('https://www.google.com/maps/search/?api=1&query=21.0278%2C105.8342');
    expect(googleMapsUrl('geo:21.0278,105.8342?z=15')).toBe('https://www.google.com/maps/search/?api=1&query=21.0278%2C105.8342');
    expect(googleMapsUrl('https://maps.app.goo.gl/abc')).toBe('https://maps.app.goo.gl/abc');
    expect(googleMapsUrl('maps.google.com/?q=Hanoi')).toBe('https://maps.google.com/?q=Hanoi');
    expect(googleMapsUrl('https://www.google.com/maps/place/Hanoi')).toBe('https://www.google.com/maps/place/Hanoi');
    expect(googleMapsUrl('www.google.com.vn/maps/place/Hanoi')).toBe('https://www.google.com.vn/maps/place/Hanoi');
    expect(googleMapsUrl('Hanoi: 12 Nguyễn Trãi')).toBe('https://www.google.com/maps/search/?api=1&query=Hanoi%3A%2012%20Nguy%E1%BB%85n%20Tr%C3%A3i');
    expect(googleMapsUrl('')).toBeNull(); expect(googleMapsUrl(null)).toBeNull(); expect(googleMapsUrl('https://meet.google.com/abc')).toBeNull(); expect(googleMapsUrl('https://www.google.com/maps-evil')).toBeNull(); expect(googleMapsUrl('javascript:alert(1)')).toBeNull();
  });
  it('shows multi-day events on each covered date', () => {
    expect(getEventOccurrence(event, '2026-12-20')).toBeNull();
    expect(getEventOccurrence(event, '2026-12-21')).toEqual({ start: '2026-12-21', end: '2026-12-23' });
    expect(getEventOccurrence(event, '2026-12-22')).not.toBeNull();
    expect(getEventOccurrence(event, '2026-12-23')).not.toBeNull();
    expect(getEventOccurrence(event, '2026-12-24')).toBeNull();
  });
  it('clamps the visible interval for each day', () => {
    expect(eventDayMinutes(event, '2026-12-21')).toEqual({ start: 1380, end: 1440 });
    expect(eventDayMinutes(event, '2026-12-22')).toEqual({ start: 0, end: 1440 });
    expect(eventDayMinutes(event, '2026-12-23')).toEqual({ start: 0, end: 60 });
  });
  it('uses Vietnam dates for timestamps and displays clipped daily times', () => {
    const timestamp = { startDate: '2026-12-20T17:30:00Z', endDate: '2026-12-20T18:00:00Z', recurring: null };
    expect(getEventOccurrence(timestamp, '2026-12-21')).not.toBeNull();
    expect(eventTimeRange(timestamp, '2026-12-21')).toBe('00:30 - 01:00');
    expect(eventTimeRange(event, '2026-12-22')).toBe('00:00 - 24:00');
  });
  it('marks Google all-day events and excludes the next day when a timed event ends at midnight', () => {
    const allDay = { startDate: '2026-12-21', endDate: '2026-12-22', recurring: null, googleEventId: 'g1' };
    expect(eventDayMinutes(allDay, '2026-12-21')).toEqual({ start: 0, end: 1440 }); expect(eventTimeRange(allDay, '2026-12-22')).toBe('Cả ngày');
    const midnight = { startDate: '2026-12-21T23:00', endDate: '2026-12-22T00:00', recurring: null, googleEventId: 'g2' };
    expect(getEventOccurrence(midnight, '2026-12-22')).toBeNull(); expect(getEventOccurrence(midnight, '2026-12-21')).not.toBeNull();
  });
  it('supports recurring weekdays and an inclusive end', () => {
    const recurring = { startDate: '2026-12-21T09:00', endDate: '2026-12-21T10:00', recurring: 'weekly_custom:1,3|2026-12-28' };
    expect(getEventOccurrence(recurring, '2026-12-23')).not.toBeNull();
    expect(getEventOccurrence(recurring, '2026-12-28')).not.toBeNull();
    expect(getEventOccurrence(recurring, '2026-12-29')).toBeNull();
    expect(getEventOccurrence(recurring, '2026-12-30')).toBeNull();
  });
  it('retains subminute precision and represents exact point events without hiding them', () => {
    const point = { startDate: '2026-12-21T21:55', endDate: '2026-12-21T21:55', recurring: null };
    const seconds = { startDate: '2026-12-21T21:55:10', endDate: '2026-12-21T21:55:40', recurring: null };
    expect(eventDayMinutes(point, '2026-12-21')).toEqual({ start: 1315, end: 1315 }); expect(eventTimeRange(point, '2026-12-21')).toBe('21:55');
    expect(eventDayMinutes(seconds, '2026-12-21')).toEqual({ start: 1315 + 10 / 60, end: 1315 + 40 / 60 }); expect(eventTimeRange(seconds, '2026-12-21')).toBe('21:55:10 - 21:55:40');
  });
  it('clamps monthly recurrences without drifting the original anchor', () => {
    const recurring = { startDate: '2026-01-31T09:00', endDate: '2026-01-31T10:00', recurring: 'monthly' };
    expect(getEventOccurrence(recurring, '2026-02-28')).not.toBeNull();
    expect(getEventOccurrence(recurring, '2026-03-28')).toBeNull();
    expect(getEventOccurrence(recurring, '2026-03-31')).not.toBeNull();
  });
});
