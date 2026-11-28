import { isRestaurantCurrentlyOpen } from './restaurant-availability';

const mondayOpen = {
  isActive: true,
  workingDays: ['Monday'],
  openHours: '08:00',
  closeHours: '22:00',
};

describe('isRestaurantCurrentlyOpen', () => {
  it('is open during configured working hours in the store timezone', () => {
    expect(
      isRestaurantCurrentlyOpen(
        mondayOpen,
        new Date('2026-03-23T09:00:00.000Z'),
        'Africa/Lagos',
      ),
    ).toBe(true);
  });

  it('is closed before opening and after closing', () => {
    expect(
      isRestaurantCurrentlyOpen(
        mondayOpen,
        new Date('2026-03-23T06:30:00.000Z'),
        'Africa/Lagos',
      ),
    ).toBe(false);
    expect(
      isRestaurantCurrentlyOpen(
        mondayOpen,
        new Date('2026-03-23T22:30:00.000Z'),
        'Africa/Lagos',
      ),
    ).toBe(false);
  });

  it('is closed when manually deactivated or outside working days', () => {
    expect(
      isRestaurantCurrentlyOpen(
        { ...mondayOpen, isActive: false },
        new Date('2026-03-23T09:00:00.000Z'),
        'Africa/Lagos',
      ),
    ).toBe(false);
    expect(
      isRestaurantCurrentlyOpen(
        mondayOpen,
        new Date('2026-03-24T09:00:00.000Z'),
        'Africa/Lagos',
      ),
    ).toBe(false);
  });

  it('fails closed when the manual availability state is missing', () => {
    expect(
      isRestaurantCurrentlyOpen(
        { ...mondayOpen, isActive: undefined },
        new Date('2026-03-23T09:00:00.000Z'),
        'Africa/Lagos',
      ),
    ).toBe(false);
  });

  it('is available again after a manual reopening during scheduled hours', () => {
    expect(
      isRestaurantCurrentlyOpen(
        { ...mondayOpen, isActive: true },
        new Date('2026-03-23T09:00:00.000Z'),
        'Africa/Lagos',
      ),
    ).toBe(true);
  });

  it('handles an overnight schedule across working-day boundaries', () => {
    const overnight = {
      ...mondayOpen,
      openHours: '22:00',
      closeHours: '02:00',
    };

    expect(
      isRestaurantCurrentlyOpen(
        overnight,
        new Date('2026-03-23T23:30:00.000Z'),
        'Africa/Lagos',
      ),
    ).toBe(true);
    expect(
      isRestaurantCurrentlyOpen(
        overnight,
        new Date('2026-03-24T00:30:00.000Z'),
        'Africa/Lagos',
      ),
    ).toBe(true);
  });

  it('fails closed when the schedule is missing or invalid', () => {
    expect(
      isRestaurantCurrentlyOpen(
        { isActive: true },
        new Date('2026-03-23T09:00:00.000Z'),
        'Africa/Lagos',
      ),
    ).toBe(false);
  });
});
