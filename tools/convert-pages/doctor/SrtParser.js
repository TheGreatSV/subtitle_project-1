// The doctor (a copy of SRT Creator X's src/Utils/SubtitleDoctor.js) imports msToTime from the
// app's SrtParser. On the website it comes from the editor's own time helpers instead.
export { formatTime as msToTime } from '../../../src/lib/time';
