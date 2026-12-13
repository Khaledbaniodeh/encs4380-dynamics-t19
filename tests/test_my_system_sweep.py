import unittest
from python.my_system import summarize_sweep


def capture(drift=False):
    cpr=2400
    segments=[{'duty':d,'start_ms':1000+i*6000,'end_ms':7000+i*6000,
               'acknowledged':True,'duration_met':True} for i,d in enumerate([65,95,127])]
    rows=[];count=0
    for t in range(0,20001,20):
        index=(t-1000)//6000
        if 0<=index<3:
            rpm=[100,150,200][index]
            if drift: rpm+=max(0,(t-segments[index]['start_ms']-2000)/40)
            duty=segments[index]['duty']*100/255
            count+=rpm*cpr/3000
        else:duty=0
        rows.append([t,round(duty,2),round(count)])
    return rows,cpr,segments


class SweepSummaryTests(unittest.TestCase):
    def test_known_speed_means_and_window_agreement(self):
        rows,cpr,segments=capture()
        result=summarize_sweep(rows,cpr,segments,True)
        self.assertEqual(result['completed_levels'],3)
        self.assertEqual(result['lowest_tested_duty_with_motion'],65)
        self.assertAlmostEqual(result['highest_mean_rpm'],200)
        for level,expected in zip(result['levels'],[100,150,200]):
            self.assertAlmostEqual(level['mean_rpm'],expected)
            self.assertTrue(level['window_agreement'])

    def test_continued_drift_is_not_labelled_as_steady(self):
        rows,cpr,segments=capture(True)
        result=summarize_sweep(rows,cpr,segments,True)
        self.assertTrue(all(not v['window_agreement'] for v in result['levels']))
        self.assertTrue(all(v['status']=='Still changing / review' for v in result['levels']))

    def test_partial_level_does_not_define_a_maximum(self):
        rows,cpr,segments=capture()
        rows=[r for r in rows if r[0]<=2800]
        segments=[{**segments[0],'end_ms':2800,'duration_met':False}]
        result=summarize_sweep(rows,cpr,segments,False)
        self.assertEqual(result['completed_levels'],0)
        self.assertIsNone(result['highest_mean_rpm'])
        self.assertFalse(result['levels'][0]['window_agreement'])

    def test_delayed_samples_require_review_even_for_constant_speed(self):
        rows,cpr,segments=capture()
        rows=[r for r in rows if not 6000<r[0]<6400]
        result=summarize_sweep(rows,cpr,segments,True)
        self.assertFalse(result['levels'][0]['window_agreement'])
        self.assertEqual(result['levels'][0]['status'],'Insufficient or delayed samples')

    def test_calibration_rescales_speed_without_rewriting_counts(self):
        rows,cpr,segments=capture(); original=[r[:] for r in rows]
        result=summarize_sweep(rows,cpr*2,segments,True)
        self.assertAlmostEqual(result['highest_mean_rpm'],100)
        self.assertEqual(rows,original)

    def test_no_motion_is_not_invented(self):
        rows,cpr,segments=capture()
        for row in rows:row[2]=0
        result=summarize_sweep(rows,cpr,segments,True)
        self.assertIsNone(result['lowest_tested_duty_with_motion'])
        self.assertEqual(result['highest_mean_rpm'],0)

    def test_invalid_raw_inputs_are_rejected(self):
        rows,cpr,segments=capture()
        for wrong in [0,float('nan')]:
            with self.assertRaises(ValueError):summarize_sweep(rows,wrong,segments,True)
        with self.assertRaises(ValueError):summarize_sweep(list(reversed(rows)),cpr,segments,True)
        with self.assertRaises(ValueError):summarize_sweep(rows,cpr,[{'duty':256}],True)

if __name__=='__main__':unittest.main()
