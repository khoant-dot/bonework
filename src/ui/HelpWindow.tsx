import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import './help-window.css';

export type HelpTopic = 'skins' | 'constraints' | 'ik' | 'transform' | 'path' | 'events' | 'particles' | 'attachments'
  | 'mesh' | 'weights' | 'dopesheet' | 'graph' | 'export' | 'bones';
interface Guide { title: string; overview: string; steps: { title: string; body: string }[]; tip: string }
const GUIDES: Record<HelpTopic, Guide> = {
  skins: {
    title: 'Skins', overview: 'Các skin dùng chung bộ xương. Cùng một slot và placeholder có thể hiển thị hình khác nhau trong từng skin.',
    steps: [
      { title: 'Chọn hình cho skin', body: 'Mở Skins và nhấn tên một skin, hoặc dùng New skin. Chọn slot và ô tương ứng trong Skin images. Dùng Set image để gán ảnh riêng hoặc Copy default để lấy hình mặc định.' },
      { title: 'Ghim và sắp thứ tự', body: 'Nhấn biểu tượng ghim cạnh những skin muốn phối. Trong Pinned skins, kéo hàng hoặc dùng mũi tên. Khi hai skin dùng chung placeholder, hình ở hàng trên sẽ hiện.' },
      { title: 'Sửa đúng skin', body: 'Nhấn tên skin để làm việc với nó. Skin chưa ghim được ưu tiên trên danh sách ghim. Skin đã ghim giữ vị trí. Nếu hình thuộc một skin ghim khác, nhấn Edit skin trong thuộc tính slot.' },
      { title: 'Lưu và xuất bản phối', body: 'Save lưu skin đang chọn và thứ tự ghim vào .bonework. Chọn Current skin mix khi xuất PNG, GIF hoặc video. Spine JSON lưu các skin riêng để dùng trong runtime.' },
    ], tip: 'Thay hàng loạt: nút thư mục cạnh ô chọn skin trên thanh trên cùng lấy mọi PNG trong một thư mục có tên trùng với hình của skeleton và gán cho skin đang xem; vị trí và mesh giữ theo hình gốc. Đang xem default thì thư mục thành một skin mới mang tên thư mục. Skin membership trong Setup cho phép chọn bone và constraint sẽ hoạt động cùng skin.',
  },
  constraints: {
    title: 'Constraints', overview: 'Constraint tạo quan hệ điều khiển giữa các bone hoặc giữa bone và đường dẫn. Các mục được tính theo thứ tự trong danh sách.',
    steps: [
      { title: 'Chọn loại quan hệ', body: 'Trong Setup, chọn bone cần điều khiển; Ctrl+click để chọn nhiều bone cho Transform hoặc Path. Mở Constraints rồi nhấn + IK, + Transform hoặc + Path.' },
      { title: 'Chọn đích', body: 'Viewport hiện dòng nhắc: click thẳng lên bone đích (hoặc click tên bone trong Tree) là constraint được tạo. Esc để huỷ. Vẫn có thể chọn theo tên ở ô "or by name". Với Path, đích là slot chứa đường dẫn.' },
      { title: 'Chỉnh từng constraint', body: 'Chọn tên constraint trong cây để xem thuộc tính. Ở hàng Bones, click tên để thấy bone đó, nút + để thêm bone và dấu × để bỏ bone. Nút hình tâm ngắm ở hàng Target đổi đích bằng một click trong viewport. Mix bằng 0 là không tác động; bằng 1 là tác động đầy đủ.' },
      { title: 'Sắp thứ tự và tạo key', body: 'Dùng các nút lên/xuống trong Setup để đổi thứ tự tính. Sang Animate, chọn frame và nhấn nút hình thoi để ghi giá trị thành key.' },
    ], tip: 'Nếu kết quả khó hiểu, kiểm tra bone theo sau, Target, Mix và thứ tự constraint trước.',
  },
  ik: {
    title: 'IK', overview: 'IK xoay một bone hoặc chuỗi hai bone để hướng tới một bone đích. Hữu ích cho tay, chân và các khớp nối.',
    steps: [
      { title: 'Chọn đầu chuỗi', body: 'Trong Setup, chọn bone đầu tiên (hoặc chọn cả bone cha và bone con cho chuỗi hai bone). Mở Constraints rồi nhấn + IK.' },
      { title: 'Chọn chuỗi và Target', body: 'Ở hàng Chain, giữ 1 bone hoặc chọn một bone con làm bone thứ hai. Rồi click bone đích trong viewport; click vào chỗ trống sẽ tạo luôn một bone đích mới ở đó. Target phải nằm ngoài chuỗi.' },
      { title: 'Kiểm tra tư thế', body: 'Di chuyển bone Target để xem chuỗi đi theo. Chỉnh Mix; với hai bone, Bend + đổi phía gập và Soft làm dịu khi gần duỗi thẳng.' },
      { title: 'Tạo hoạt ảnh', body: 'Sang Animate để tạo key cho bone Target. Nút Key IK ghi các giá trị IK ở frame hiện tại.' },
    ], tip: 'IK không cần bạn kéo riêng từng khớp: thử di chuyển Target sau khi tạo xong.',
  },
  transform: {
    title: 'Transform', overview: 'Transform constraint cho một bone đi theo vị trí, góc xoay, tỉ lệ hoặc độ nghiêng của bone đích.',
    steps: [
      { title: 'Chọn bone đi theo', body: 'Trong Setup, chọn bone cần điều khiển; Ctrl+click để chọn nhiều bone cùng theo một đích. Mở Constraints rồi nhấn + Transform.' },
      { title: 'Gán bone đích', body: 'Click bone đích trong viewport hoặc trong Tree; constraint được tạo và mở thuộc tính ngay. Cũng có thể chọn theo tên ở Transform target rồi nhấn nút thêm.' },
      { title: 'Chọn mức ảnh hưởng', body: 'Rot, Move, Scale và Shear có Mix riêng từ 0 đến 1. Chỉ tăng những thành phần muốn đi theo.' },
      { title: 'Tinh chỉnh và tạo key', body: 'Trong Setup, dùng Offset, Local và Relative để chỉnh cách theo đích. Trong Animate, nhấn Key transform để ghi các giá trị Mix.' },
    ], tip: 'Bắt đầu bằng một thành phần Mix để dễ thấy tác động, rồi thêm các thành phần còn lại.',
  },
  path: {
    title: 'Path', overview: 'Path constraint điều khiển bone dọc theo một đường dẫn. Đường dẫn là attachment trong một slot; constraint là quan hệ đi theo nó.',
    steps: [
      { title: 'Tạo hoặc chọn đường', body: 'Trong Setup, chọn các bone cần chạy trên đường (Ctrl+click để chọn nhiều), nhấn + Path rồi dùng + Path slot hoặc + Closed path slot: đường mới được vẽ đi qua chính các bone đó nên chúng không bị nhảy chỗ.' },
      { title: 'Gắn bone vào đường', body: 'Chọn đường ở Path target rồi nhấn + Path constraint. Đường luôn hiện trong viewport khi bật hiển thị bone; nút hình đường cong ở hàng Path mở các điểm của đường để kéo chỉnh.' },
      { title: 'Chỉnh cách đi theo', body: 'Pos đặt vị trí trên đường; Space đặt khoảng cách. Các chế độ Position, Spacing và Rotate quyết định cách các giá trị được hiểu.' },
      { title: 'Cho bone chạy dọc đường', body: 'Sang Animate, đổi Pos ở các frame khác nhau. Dùng Key position, Key spacing hoặc Key mix để ghi kênh tương ứng.' },
    ], tip: 'Đổi đường cong ở attachment; đổi mức đi theo hoặc vị trí chạy ở constraint.',
  },
  events: {
    title: 'Events', overview: 'Event là dấu mốc trong hoạt ảnh kèm dữ liệu, chẳng hạn thời điểm bước chân hoặc va chạm. Phần mềm dùng dữ liệu xuất ra sẽ xử lý dấu mốc này.',
    steps: [
      { title: 'Tạo định nghĩa', body: 'Trong Setup, mở Events và thêm event. Chọn tên event trong cây để xem các giá trị mặc định.' },
      { title: 'Đặt dữ liệu', body: 'Int, Float và Text chứa dữ liệu tùy ý. Audio, Vol và Bal là thông tin âm thanh đi kèm event.' },
      { title: 'Đặt dấu mốc', body: 'Sang Animate, chọn frame cần đánh dấu rồi nhấn Key event. Có thể chỉnh dữ liệu cho key ở frame đó.' },
      { title: 'Kiểm tra thời điểm', body: 'Dopesheet có hàng event riêng. Chọn hoặc di chuyển key trên hàng này để chỉnh thời điểm phát sự kiện.' },
    ], tip: 'Event không tự làm nhân vật chuyển động. Chuyển động vẫn được tạo bằng key bone, attachment hoặc constraint.',
  },
  particles: {
    title: 'Particles', overview: 'Emitter phát ra các hạt như tia lửa, khói, mưa. Spine 3.8 không có particle, nên Bonework nướng mỗi hạt thành một xương, một slot và các key thường. File xuất ra chạy trong game như mọi animation khác.',
    steps: [
      { title: 'Tạo emitter', body: 'Mở animation cần hiệu ứng, chọn xương phát hạt rồi bấm + ở mục Particles. Hạt chỉ hiện trong animation đó; Setup và các animation khác không đổi.' },
      { title: 'Chọn kiểu', body: 'Apply a preset đổi nhanh sang Sparkle, Fire, Smoke, Rain, Snow hoặc Burst. Image là hình của mỗi hạt: dùng hình dựng sẵn hoặc PNG đã thêm vào project.' },
      { title: 'Chỉnh chuyển động', body: 'Count, Life, Speed, Angle, Spread và Gravity quyết định hạt bay thế nào. Loop phát liên tục và khép vòng không giật; tắt Loop để nổ một lần từ frame Start.' },
      { title: 'Chỉnh hình', body: 'Scale, Spin, Color, Fade và Blend đổi dáng hạt theo vòng đời. Tắt Follow bone để hạt ở lại chỗ sinh ra, tạo vệt kéo theo xương đang chạy.' },
    ], tip: 'Mỗi lần chỉnh, key của hạt được nướng lại, nên đừng sửa tay key của xương hạt. Emitter chỉ lưu trong project .bonework; file .spine và file xuất chỉ giữ kết quả đã nướng. 20–40 hạt thường là đủ.',
  },
  attachments: {
    title: 'Attachments', overview: 'Bone điều khiển chuyển động, slot giữ thứ tự vẽ và màu, còn attachment là hình hoặc dữ liệu gắn vào slot.',
    steps: [
      { title: 'Chọn đúng đối tượng', body: 'Mở bone trong Tree rồi chọn slot hoặc attachment bên dưới. Thuộc tính bên phải cho biết hình đang được chỉnh.' },
      { title: 'Chọn hình hiển thị', body: 'Slot image chọn attachment đang hiện. Opacity thay đổi độ trong suốt; Blend chọn cách hòa màu trong Setup.' },
      { title: 'Sắp trước và sau', body: 'Mở Draw Order. Nắm một hàng và kéo thả tới vị trí mới (đường kẻ xanh cho biết chỗ sẽ thả), hoặc dùng các nút lên/xuống cạnh slot. Danh sách đi từ phía sau ra phía trước. Trong Animate, thao tác này tạo key draw order tại frame đang đứng. Mỗi hàng ghi tên slot, kèm tên attachment đang hiện nếu khác tên slot.' },
      { title: 'Đổi hình trong hoạt ảnh', body: 'Trong Animate, chọn frame và tạo key attachment. Các đoạn màu xanh lá trong Dopesheet giúp thấy hình nào đang được giữ giữa các key.' },
    ], tip: 'Chọn một attachment để chỉnh không nhất thiết đổi hình đang hiển thị. Dùng Slot image hoặc nút hiển thị để đổi hình. Trong Animate, bấm con mắt ở Tree sẽ tạo key hiện/ẩn hình ngay tại frame đang đứng. Đổi tên slot hoặc attachment bằng F2 hay nhấp đúp ngay trong Tree; các nút nhân bản và xoá của mục đang chọn nằm ở đầu Tree.',
  },
  mesh: {
    title: 'Mesh', overview: 'Mesh chia hình thành các tam giác để tạo biến dạng. Chỉnh cấu trúc trong Setup; tạo key biến dạng trong Animate.',
    steps: [
      { title: 'Mở công cụ mesh', body: 'Trong Setup, chọn hình rồi nhấn Edit Mesh ở dưới canvas. Nếu hình còn là region, thao tác này chuyển nó thành mesh.' },
      { title: 'Tạo và nối điểm', body: 'Create thêm vertex bên trong hoặc trên cạnh. Modify kéo vertex; Connect nối hai vertex; Delete bỏ vertex được chọn.' },
      { title: 'Vẽ lại đường bao', body: 'New bắt đầu đường bao mới. Đặt ít nhất ba điểm rồi bấm lại điểm đầu hoặc Close Outline để khép kín. Cancel Outline bỏ bản đang vẽ.' },
      { title: 'Thử Trace và hoàn tất', body: 'Trace tạo bản xem trước theo vùng ảnh có alpha. Chỉnh Alpha cutoff, Simplify và Margin rồi Apply Trace. Nhấn Done để kết thúc chỉnh mesh.' },
    ], tip: 'Undo khôi phục thay đổi mesh. Trace cần mesh chưa bind weights; hãy kiểm tra bản xem trước trước khi Apply.',
  },
  weights: {
    title: 'Weights', overview: 'Weight quyết định mỗi bone ảnh hưởng bao nhiêu lên một vertex. Tổng ảnh hưởng của các bone trên một vertex được chuẩn hóa.',
    steps: [
      { title: 'Chuẩn bị bone ảnh hưởng', body: 'Chọn mesh trong Setup, mở Weights và thêm các bone bằng + Bone. Bind mesh to bone hoặc Auto weights phân bố ảnh hưởng theo khoảng cách.' },
      { title: 'Tô ảnh hưởng', body: 'Chọn bone trong danh sách rồi bật Paint weights. Add tăng, Erase giảm và Replace đặt ảnh hưởng; Radius và Strength chỉnh cỡ và sức cọ.' },
      { title: 'Chỉnh chính xác từng điểm', body: 'Mở Vertex, chọn điểm rồi nhập weight cho từng bone. Add influence thêm bone đang chọn vào điểm đó.' },
      { title: 'Làm mượt và kiểm tra', body: 'Smooth weights làm mềm phân bố giữa các điểm lân cận. Kéo bone để xem mesh biến dạng; dùng Undo nếu kết quả chưa phù hợp.' },
    ], tip: 'Prune bỏ ảnh hưởng quá nhỏ và giới hạn số bone trên mỗi vertex; chỉ dùng khi đã hài lòng với chuyển động.',
  },
  dopesheet: {
    title: 'Dopesheet', overview: 'Dopesheet sắp key theo thời gian. Mỗi hàng là một kênh; các key được chọn có thể chỉnh cùng nhau.',
    steps: [
      { title: 'Chọn một nhóm key', body: 'Bấm key để chọn. Giữ Ctrl hoặc Shift để thêm/bớt; kéo vùng trống trên các hàng để quét chọn nhiều key.' },
      { title: 'Co giãn hoặc đảo chiều', body: 'Kéo một key để dời cả nhóm. Muốn đổi tốc độ, kéo một đầu của vùng chọn trên thước thời gian. Kéo qua đầu kia để đảo chiều. Giữ Shift để đặt đầu vùng giữa hai frame.' },
      { title: 'Sao chép tại playhead', body: 'Ctrl+C sao chép nhóm; đặt playhead ở frame đích rồi Ctrl+V. Empty frames tránh đè key, Replace keys thay key trùng, Insert time đẩy phần sau ra.' },
      { title: 'Nhập frame chính xác', body: 'Mở Retime, nhập Start frame và End frame rồi bấm Apply range. Reverse keys đảo thứ tự trong khoảng đang chọn. Ctrl+Z hoàn tác cả nhóm. Mở Graph để xem đường cong sau khi đổi nhịp.' },
    ], tip: 'Zoom thời gian: giữ Ctrl rồi lăn chuột, hoặc lăn chuột trên thước Frame; ba nút kính lúp để thu nhỏ, phóng to và vừa khít toàn bộ key. Dopesheet tự cuộn tới hàng của bone hoặc slot vừa chọn hay vừa chỉnh; key ẩn hình (Hidden) có màu đỏ. Mũi tên trái/phải đưa playhead tới key gần nhất ở bên đó; Alt + mũi tên dời các key đang chọn một frame. Bấm dấu trên hàng tổng hợp để chọn tất cả key cùng thời điểm. Dùng Mix preview ở thanh phát để xem thử chuyển tiếp hoặc chồng hai animation mà không sửa key.' },
  graph: {
    title: 'Graph', overview: 'Graph hiển thị giá trị theo thời gian. Hình dạng đường cong quyết định tốc độ thay đổi giữa các key.',
    steps: [
      { title: 'Chọn kênh cần chỉnh', body: 'Chọn bone hoặc nhóm key ở Dopesheet, rồi mở Graph. Danh sách bên trái cho phép hiện hoặc ẩn từng đường cong.' },
      { title: 'Đưa key vào tầm nhìn', body: 'Frame all đưa mọi đường đang hiện vào khung; Focus key phóng tới các key đã chọn. Có thể dùng phím A hoặc F khi đang ở Graph.' },
      { title: 'Chỉnh thời gian và giá trị', body: 'Kéo key để đổi thời gian hoặc giá trị theo chế độ trục đang bật. Ô Value cho phép nhập giá trị chính xác của key đang chọn.' },
      { title: 'Chỉnh chuyển động giữa key', body: 'Chọn kiểu tangent hoặc kéo tay nắm Bézier. Linear giữ tốc độ đều; Stepped giữ nguyên giá trị đến key tiếp theo.' },
    ], tip: 'Copy/Paste dùng chung với Dopesheet. Các kênh rời rạc như attachment và event vẫn được chỉnh thời điểm trong Dopesheet.',
  },
  export: {
    title: 'Export', overview: 'JSON xuất skeleton cho runtime Spine 3.8. PNG, GIF, MP4 và MOV xuất kết quả hình ảnh của một hoạt ảnh.',
    steps: [
      { title: 'Chọn dạng xuất', body: 'Mở Export rồi chọn JSON hoặc định dạng hình/video. JSON bao gồm toàn bộ skin và animation trong tài liệu.' },
      { title: 'Chọn thiết lập đích', body: 'Với JSON, chọn Target phù hợp. Unity dùng .atlas.txt; thiết lập PMA hoặc Straight alpha cần khớp vật liệu và không gian màu của dự án.' },
      { title: 'Chọn phạm vi hình ảnh', body: 'Với hình/video, chọn Animation, Skin, kích thước, FPS và khoảng From–To. Frame To cũng được xuất; MP4 dùng nền không trong suốt.' },
      { title: 'Xuất và kiểm tra', body: 'Nhấn Choose location and export rồi chọn nơi lưu. Giữ JSON, atlas và các trang PNG đi cùng nhau khi nhập vào runtime.' },
    ], tip: 'Bật Write Unity import guide nếu cần bản hướng dẫn thiết lập texture và material đi kèm dữ liệu.',
  },
  bones: {
    title: 'Bones', overview: 'Bone là khung điều khiển vị trí và chuyển động. Setup tạo cấu trúc và tư thế gốc; Animate tạo các thay đổi theo thời gian.',
    steps: [
      { title: 'Tạo và chọn bone', body: 'Trong Setup, chọn bone cha trong Tree, bật công cụ Create bone rồi kéo trên canvas. Chọn bone ở Tree hoặc trên canvas để chỉnh.' },
      { title: 'Chỉnh tư thế gốc', body: 'Dùng Move, Rotate hoặc Scale và gizmo trên canvas. Transform cho phép nhập số; biểu tượng liên kết ở Scale giữ tỉ lệ hai trục.' },
      { title: 'Tạo key chuyển động', body: 'Chọn một animation, đặt frame rồi chỉnh bone. Bật Auto Key để ghi thay đổi hoặc nhấn hình thoi cạnh kênh cần lưu.' },
      { title: 'Xem lại chuyển động', body: 'Phát animation và xem key ở Dopesheet. Dùng Graph để điều chỉnh tốc độ giữa các key; Ctrl+Z hoàn tác thao tác chỉnh sửa.' },
    ], tip: 'Nhấn Tab để chuyển qua lại giữa Setup và Animate; khi quay lại Animate, animation và frame đang làm được giữ nguyên. Slot và attachment nằm dưới bone trong Tree. Trong Animate, bật Ghosting (onion skin) để xem bóng mờ các frame trước/sau khi chỉnh nhịp chuyển động.' },
};

const HELP_EVENT = 'bonework-help';
interface HelpRequest { topic: HelpTopic; trigger: HTMLElement }
interface OpenGuide extends HelpRequest { container: HTMLElement; serial: number }
interface Point { x: number; y: number }

export function HelpButton({ topic }: { topic: HelpTopic }) {
  return <button type="button" className="help-button" aria-label={`Help: ${GUIDES[topic].title}`}
    title={`Hướng dẫn ${GUIDES[topic].title}`}
    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
    onKeyUp={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }} onClick={event => {
      event.preventDefault(); event.stopPropagation();
      window.dispatchEvent(new CustomEvent<HelpRequest>(HELP_EVENT, { detail: { topic, trigger: event.currentTarget } }));
    }}><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
      <circle cx="10" cy="10" r="7.3" /><path d="M7.8 7.4a2.3 2.3 0 0 1 4.5.7c0 1.7-2.3 1.8-2.3 3.4" /><path d="M10 13v1.2" />
    </svg></button>;
}

/** One nonmodal host, shared by all contextual HelpButtons. */
export function HelpWindow() {
  const [open, setOpen] = useState<OpenGuide | null>(null);
  const [step, setStep] = useState(0);
  const [position, setPosition] = useState<Point>({ x: 16, y: 64 });
  const panel = useRef<HTMLDivElement>(null);
  const serial = useRef(0);
  const drag = useRef<{ pointerId: number; dx: number; dy: number } | null>(null);
  const previousPosition = useRef(false);
  const close = () => {
    drag.current = null;
    const trigger = open?.trigger;
    setOpen(null);
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  };
  const clamp = (next: Point): Point => {
    const rect = panel.current?.getBoundingClientRect();
    const width = rect?.width ?? Math.min(360, window.innerWidth - 16);
    const height = rect?.height ?? 350;
    return { x: Math.max(8, Math.min(next.x, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(next.y, window.innerHeight - height - 8)) };
  };
  useEffect(() => {
    const receive = (event: Event) => {
      const request = (event as CustomEvent<HelpRequest>).detail;
      if (!request || !Object.hasOwn(GUIDES, request.topic) || !(request.trigger instanceof HTMLElement)) return;
      setOpen({ ...request, serial: ++serial.current,
        container: request.trigger.closest<HTMLDialogElement>('dialog[open]') ?? document.body });
      setStep(0);
      if (!previousPosition.current) {
        setPosition({ x: Math.max(16, window.innerWidth - 720), y: Math.max(48, window.innerHeight - 430) });
        previousPosition.current = true;
      }
    };
    window.addEventListener(HELP_EVENT, receive);
    return () => window.removeEventListener(HELP_EVENT, receive);
  }, []);
  useLayoutEffect(() => {
    if (!open) return;
    setPosition(current => clamp(current));
    panel.current?.focus({ preventScroll: true });
  }, [open?.serial]);
  useEffect(() => {
    if (!open) return;
    const fit = () => setPosition(current => {
      const next = clamp(current);
      return current.x === next.x && current.y === next.y ? current : next;
    });
    const resize = new ResizeObserver(fit);
    if (panel.current) resize.observe(panel.current);
    window.addEventListener('resize', fit);
    // A guide opened from Export lives inside that modal so it is not inert.
    // Close the guide too if its owner is closed or unmounted.
    const owner = open.container instanceof HTMLDialogElement ? open.container : null;
    const ownerChanges = owner ? new MutationObserver(() => {
      if (!owner.isConnected || !owner.open) { drag.current = null; setOpen(null); }
    }) : null;
    ownerChanges?.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
    return () => { resize.disconnect(); ownerChanges?.disconnect(); window.removeEventListener('resize', fit); };
  }, [open?.serial]);
  if (!open) return null;
  const guide = GUIDES[open.topic], currentStep = guide.steps[step];
  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const active = drag.current;
    if (active?.pointerId !== event.pointerId) return;
    // The final move may be coalesced when the pointer leaves the window.
    if (event.type === 'pointerup') setPosition(clamp({ x: event.clientX - active.dx, y: event.clientY - active.dy }));
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return createPortal(<div className="help-window" role="dialog" aria-modal="false" aria-label={`${guide.title} guide`}
    lang="vi" tabIndex={-1} ref={panel} style={{ left: position.x, top: position.y }}
    onKeyDown={event => {
      // Contain editor shortcuts only when the guide itself owns keyboard focus.
      event.stopPropagation();
      if (event.key === 'Escape') { event.preventDefault(); close(); }
    }} onKeyUp={event => event.stopPropagation()}>
    <header className="help-window-header">
      <button type="button" className="help-window-handle" aria-label="Move guide"
        title="Kéo để di chuyển; dùng phím mũi tên khi nút này được chọn"
        onPointerDown={event => {
          if (event.button !== 0) return;
          event.preventDefault(); event.currentTarget.focus({ preventScroll: true });
          const rect = panel.current!.getBoundingClientRect();
          drag.current = { pointerId: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top };
          event.currentTarget.setPointerCapture(event.pointerId);
        }} onPointerMove={event => {
          const active = drag.current;
          if (active?.pointerId === event.pointerId) setPosition(clamp({ x: event.clientX - active.dx, y: event.clientY - active.dy }));
        }} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={event => {
          const delta = event.shiftKey ? 32 : 8;
          const directions: Record<string, Point> = { ArrowLeft: { x: -delta, y: 0 }, ArrowRight: { x: delta, y: 0 },
            ArrowUp: { x: 0, y: -delta }, ArrowDown: { x: 0, y: delta } };
          const direction = directions[event.key];
          if (direction) { event.preventDefault(); setPosition(current => clamp({ x: current.x + direction.x, y: current.y + direction.y })); }
        }}><svg viewBox="0 0 12 20" aria-hidden="true" fill="currentColor"><path d="M2 4h2v2H2zm6 0h2v2H8zM2 9h2v2H2zm6 0h2v2H8zM2 14h2v2H2zm6 0h2v2H8z" /></svg>
        <span><small>Hướng dẫn nhanh</small><strong>{guide.title}</strong></span></button>
      <button type="button" className="help-window-close" aria-label="Close guide" title="Đóng (Esc)" onClick={close}>×</button>
    </header>
    <div className="help-window-content">
      <label className="help-topic-picker"><span>Mục</span><select aria-label="Guide topic" value={open.topic}
        onChange={event => { setOpen({ ...open, topic: event.target.value as HelpTopic }); setStep(0); }}>
        {(Object.keys(GUIDES) as HelpTopic[]).map(topic => <option key={topic} value={topic}>{GUIDES[topic].title}</option>)}
      </select></label>
      <p className="help-overview">{guide.overview}</p>
      <section className="help-step" aria-live="polite" aria-atomic="true">
        <h3><span aria-hidden="true">{step + 1}</span>{currentStep.title}</h3><p>{currentStep.body}</p>
      </section>
      <p className="help-tip">{guide.tip}</p>
    </div>
    <footer className="help-window-footer"><span role="status">Bước {step + 1} / {guide.steps.length}</span>
      <div><button type="button" aria-label="Previous step" disabled={step === 0} onClick={() => setStep(value => value - 1)}>Trước</button>
        {step + 1 < guide.steps.length
          ? <button type="button" className="help-next" aria-label="Next step" onClick={() => setStep(value => value + 1)}>Tiếp</button>
          : <button type="button" className="help-next" aria-label="Finish guide" onClick={close}>Đã hiểu</button>}</div>
    </footer>
  </div>, open.container);
}
