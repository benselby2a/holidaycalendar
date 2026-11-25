-- A trip taken for work shouldn't count against anyone's annual leave
-- allowance, but it's still worth tracking on the calendar (in its own
-- colour) so it's visible alongside real holidays.
alter table holidaycalendar.holidays
  add column if not exists is_work_trip boolean not null default false;
