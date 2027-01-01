import DateFilter, { type DateFilterProps } from '../../../shared/DateFilter';
import { useTranslate } from '../context/TranslateContext';
import { shopDay } from '../utils/date';
export default function DateRangePicker(props: Omit<DateFilterProps, 'today' | 'translate'>) {
  const { uiT } = useTranslate();
  return <DateFilter {...props} translate={uiT} today={shopDay()} />;
}
