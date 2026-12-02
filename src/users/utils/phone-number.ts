import { BadRequestException } from '@nestjs/common';

import { COUNTRY_NUMBER_PREFIX_PATTERN } from '../../common/constants/credentials';

export function normalizePhoneNumber(phoneNumber: string, countryNumberPrefix: string): string {
  if (!COUNTRY_NUMBER_PREFIX_PATTERN.test(countryNumberPrefix)) {
    throw new BadRequestException('countryNumberPrefix must be a country calling code such as +243');
  }

  let number = phoneNumber.trim();

  if (number.startsWith(countryNumberPrefix)) {
    number = number.slice(countryNumberPrefix.length);
  } else if (/^0[0-9]{9}$/.test(number)) {
    number = number.slice(1);
  }

  if (!/^[0-9]{9}$/.test(number)) {
    throw new BadRequestException('phoneNumber must contain exactly 9 national digits');
  }

  return number;
}
