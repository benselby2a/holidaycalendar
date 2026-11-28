-- Work trips created before days_off_work defaulted to 0 (it used to be
-- computed the same way as a real holiday's) still carry whatever business-day
-- count was calculated at the time. Zero it out for any existing work trip so
-- the data matches what the app has written for every work trip since.
update holidaycalendar.holidays
set days_off_work = 0
where is_work_trip = true
  and days_off_work <> 0;
