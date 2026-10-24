-- Every account has a code now, not only guests.
alter table accounts rename column guest_code to code;
alter index accounts_guest_code rename to accounts_code;
comment on column accounts.code is 'The account''s 4-character code (letters and digits), for guests and Spotify sign-ins alike.';
