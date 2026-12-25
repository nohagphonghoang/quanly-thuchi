<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Forbidden: CLI only.');
}

$appEnv = strtolower(trim((string)(getenv('APP_ENV') ?: 'development')));
if (in_array($appEnv, ['production', 'prod'], true)) {
    fwrite(
        STDERR,
        "Bị chặn: Không được chạy database/seed.php (chứa tài khoản demo) trong môi trường APP_ENV={$appEnv}.\n"
        . "Hãy dùng scripts/init_production.php để khởi tạo roles, danh mục chuẩn và tài khoản quản trị production.\n"
    );
    exit(1);
}

require_once __DIR__ . '/../config/db.php';

$pdo->beginTransaction();
try {
    $pdo->exec("INSERT INTO roles(name,description) VALUES ('admin','Quản lý hệ thống'),('user','Người dùng') ON DUPLICATE KEY UPDATE description=VALUES(description)");
    $adminRole = (int)$pdo->query("SELECT role_id FROM roles WHERE name='admin'")->fetchColumn();
    $userRole = (int)$pdo->query("SELECT role_id FROM roles WHERE name='user'")->fetchColumn();

    $accounts = [
        ['admin@demo.vn', 'Quản trị viên Chính', 'admin'],
        ['manager@demo.vn', 'Quản lý vận hành', 'admin'],
        ['sinhvien@demo.vn', 'Nguyễn Minh An', 'user'],
        ['nhanvien@demo.vn', 'Trần Gia Bảo', 'user'],
        ['freelancer@demo.vn', 'Lê Khánh Linh', 'user'],
        ['giaodich@demo.vn', 'Phạm Quốc Huy', 'user'],
        ['giadinh@demo.vn', 'Võ Thanh Mai', 'user'],
    ];
    $password = password_hash('Demo123!', PASSWORD_DEFAULT);
    $insertUser = $pdo->prepare(
        'INSERT INTO users(role_id,full_name,email,password_hash,is_active)
         VALUES(?,?,?,?,TRUE)
         ON DUPLICATE KEY UPDATE role_id=VALUES(role_id), full_name=VALUES(full_name), password_hash=VALUES(password_hash)'
    );
    $userIds = [];
    foreach ($accounts as [$email, $name, $role]) {
        $insertUser->execute([$role === 'admin' ? $adminRole : $userRole, $name, $email, $password]);
        $userIds[$email] = (int)$pdo->query("SELECT user_id FROM users WHERE email=" . $pdo->quote($email))->fetchColumn();
    }

    $categories = [
        ['Lương','Thu'], ['Thưởng','Thu'], ['Freelance','Thu'], ['Nhà ở','Chi'],
        ['Điện nước','Chi'], ['Internet','Chi'], ['Ăn uống','Chi'], ['Đi lại','Chi'],
        ['Mua sắm','Chi'], ['Giải trí','Chi'], ['Y tế','Chi'], ['Giáo dục','Chi'],
        ['Khác','Chung'],
    ];
    $insertCategory = $pdo->prepare(
        "INSERT INTO categories(user_id,parent_id,name,category_type,is_system)
         VALUES(NULL,NULL,?,?,TRUE) ON DUPLICATE KEY UPDATE category_type=VALUES(category_type)"
    );
    $categoryIds = [];
    foreach ($categories as [$name, $type]) {
        $insertCategory->execute([$name, $type]);
        $categoryIds[$name] = (int)$pdo->query("SELECT category_id FROM categories WHERE user_id IS NULL AND name=" . $pdo->quote($name))->fetchColumn();
    }

    $walletTypes = ['Tiền mặt'=>'cash','Ngân hàng'=>'bank','Ví điện tử'=>'ewallet'];
    $walletIds = [];
    foreach ($userIds as $email => $uid) {
        $insertWallet = $pdo->prepare(
            'INSERT INTO wallets(user_id,name,wallet_type,opening_balance,is_active)
             VALUES(?,?,?,?,TRUE) ON DUPLICATE KEY UPDATE wallet_type=VALUES(wallet_type)'
        );
        foreach ($walletTypes as $name => $type) {
            $insertWallet->execute([$uid, $name, $type, $email === 'sinhvien@demo.vn' ? 1000000 : 5000000]);
            $walletIds[$uid][$name] = (int)$pdo->query("SELECT wallet_id FROM wallets WHERE user_id={$uid} AND name=" . $pdo->quote($name))->fetchColumn();
        }
    }

    $insertTx = $pdo->prepare(
        'INSERT INTO transactions(user_id,wallet_id,category_id,transaction_type,transaction_date,amount,description,category_source,external_fingerprint)
         VALUES(?,?,?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE amount=VALUES(amount), description=VALUES(description)'
    );
    $profiles = [
        'sinhvien@demo.vn' => ['income'=>4000000,'food'=>800000,'travel'=>350000,'rent'=>1800000],
        'nhanvien@demo.vn' => ['income'=>15000000,'food'=>1800000,'travel'=>900000,'rent'=>4500000],
        'freelancer@demo.vn' => ['income'=>22000000,'food'=>1600000,'travel'=>700000,'rent'=>4200000],
        'giaodich@demo.vn' => ['income'=>12000000,'food'=>2400000,'travel'=>1400000,'rent'=>5000000],
        'giadinh@demo.vn' => ['income'=>28000000,'food'=>3200000,'travel'=>1800000,'rent'=>6500000],
    ];
    $now = new DateTimeImmutable('first day of this month');
    $txCount = 0;
    foreach ($profiles as $email => $profile) {
        $uid = $userIds[$email];
        for ($monthOffset = 11; $monthOffset >= 0; $monthOffset--) {
            $month = $now->modify("-{$monthOffset} months");
            $monthText = $month->format('Y-m');
            $salaryDay = (int)$month->format('d');
            $salary = (int)round($profile['income'] * (1 + (($monthOffset % 3) * 0.02)));
            $insertTx->execute([$uid, $walletIds[$uid]['Ngân hàng'], $categoryIds['Lương'], 'Thu', $month->format('Y-m-01'), $salary, 'Lương tháng ' . $monthText, 'User', hash('sha256', "{$uid}-salary-$monthText")]);
            $txCount++;
            if ($email === 'freelancer@demo.vn' && $monthOffset % 2 === 0) {
                $insertTx->execute([$uid,$walletIds[$uid]['Ngân hàng'],$categoryIds['Freelance'],'Thu',$month->modify('+20 days')->format('Y-m-d'),5000000,'Thu nhập freelance','User',hash('sha256', "{$uid}-freelance-$monthText")]);
                $txCount++;
            }
            if ($monthOffset % 4 === 0) {
                $insertTx->execute([$uid,$walletIds[$uid]['Ngân hàng'],$categoryIds['Thưởng'],'Thu',$month->modify('+25 days')->format('Y-m-d'),2000000,'Thưởng hiệu suất','User',hash('sha256', "{$uid}-bonus-$monthText")]);
                $txCount++;
            }
            $fixed = [
                ['Nhà ở', $profile['rent'], 5, 'Tiền nhà'],
                ['Điện nước', 550000 + ($monthOffset % 4) * 50000, 8, 'Tiền điện nước'],
                ['Internet', 250000, 10, 'Internet gia đình'],
                ['Giải trí', 150000, 12, 'Subscription'],
            ];
            foreach ($fixed as [$cat, $amount, $day, $desc]) {
                $date = $month->modify("+{$day} days")->format('Y-m-d');
                $insertTx->execute([$uid, $walletIds[$uid]['Ngân hàng'], $categoryIds[$cat], 'Chi', $date, $amount, "$desc $monthText", 'User', hash('sha256', "{$uid}-fixed-$monthText-$cat")]);
                $txCount++;
            }
            for ($i = 0; $i < 16; $i++) {
                $day = 2 + (($i * 7 + $monthOffset) % 26);
                $date = $month->modify("+{$day} days")->format('Y-m-d');
                $cat = $i % 5 === 0 ? 'Đi lại' : ($i % 3 === 0 ? 'Mua sắm' : 'Ăn uống');
                $base = $cat === 'Đi lại' ? $profile['travel'] : ($cat === 'Mua sắm' ? $profile['food'] * 1.4 : $profile['food']);
                $amount = (int)round($base * (0.25 + (($i * 13 + $monthOffset) % 9) / 10));
                $desc = $cat === 'Đi lại' ? 'Grab/xăng' : ($cat === 'Mua sắm' ? 'Mua đồ dùng' : 'Ăn uống hàng ngày');
                $insertTx->execute([$uid, $walletIds[$uid][$i % 2 ? 'Tiền mặt' : 'Ví điện tử'], $categoryIds[$cat], 'Chi', $date, $amount, $desc, 'User', hash('sha256', "{$uid}-var-$monthText-$i")]);
                $txCount++;
            }
            if ($monthOffset % 4 === 0) {
                $insertTx->execute([$uid, $walletIds[$uid]['Ngân hàng'], $categoryIds['Mua sắm'], 'Chi', $month->modify('+24 days')->format('Y-m-d'), 9000000, 'Chi mua sắm bất thường', 'User', hash('sha256', "{$uid}-anomaly-$monthText")]);
                $txCount++;
            }
        }
    }

    $insertRule = $pdo->prepare(
        'INSERT INTO recurring_rules(user_id,category_id,name,amount,frequency,next_run_date,is_active)
         SELECT ?,?,?,?,?,?,TRUE
         WHERE NOT EXISTS (SELECT 1 FROM recurring_rules WHERE user_id=? AND name=?)'
    );
    foreach ($profiles as $email => $profile) {
        $uid = $userIds[$email];
        foreach ([['Nhà ở',$profile['rent'],'monthly'],['Điện nước',550000,'monthly'],['Internet',250000,'monthly'],['Giải trí',150000,'monthly']] as [$cat,$amount,$freq]) {
            $insertRule->execute([$uid,$categoryIds[$cat],$cat,$amount,$freq,$now->modify('+5 days')->format('Y-m-d'),$uid,$cat]);
        }
    }

    $insertBudget = $pdo->prepare(
        'INSERT INTO budgets(user_id,category_id,month_year,limit_amount) VALUES(?,?,?,?)
         ON DUPLICATE KEY UPDATE limit_amount=VALUES(limit_amount)'
    );
    foreach ($profiles as $email => $profile) {
        $uid = $userIds[$email];
        foreach ([['Ăn uống',$profile['food']*25],['Đi lại',$profile['travel']*20],['Mua sắm',$profile['food']*12]] as [$cat,$limit]) {
            $insertBudget->execute([$uid,$categoryIds[$cat],$now->format('Y-m'),(int)$limit]);
        }
    }

    $insertGoal = $pdo->prepare(
        'INSERT INTO saving_goals(user_id,name,target_amount,saved_amount,target_date,status)
         SELECT ?,?,?,?,?,?
         WHERE NOT EXISTS (SELECT 1 FROM saving_goals WHERE user_id=? AND name=?)'
    );
    foreach ($profiles as $email => $profile) {
        $uid = $userIds[$email];
        $insertGoal->execute([$uid,'Quỹ dự phòng',(int)($profile['income']*6),(int)($profile['income']*1.5),$now->modify('+18 months')->format('Y-m-d'),'active',$uid,'Quỹ dự phòng']);
    }

    $insertModel = $pdo->prepare(
        "INSERT INTO ml_models(model_type,version,parameters,metrics,status,trained_at)
         VALUES(?,?,?,?,?,NOW()) ON DUPLICATE KEY UPDATE metrics=VALUES(metrics), status=VALUES(status)"
    );
    foreach ([['category','1.0', '{"algorithm":"naive_bayes"}','{"f1":0.82}'],['forecast','1.0','{"algorithm":"linear"}','{"mae":0.12}'],['anomaly','1.0','{"algorithm":"mad"}','{"f1":0.78}']] as $row) {
        $insertModel->execute([$row[0],$row[1],$row[2],$row[3],'active']);
    }

    $insertTag = $pdo->prepare('INSERT INTO tags(user_id,name) VALUES(?,?) ON DUPLICATE KEY UPDATE name=VALUES(name)');
    $insertTagMap = $pdo->prepare('INSERT IGNORE INTO transaction_tags(transaction_id,tag_id) VALUES(?,?)');
    foreach ($profiles as $email => $profile) {
        $uid = $userIds[$email];
        foreach (['cần thiết','cuối tuần','mùa vụ'] as $tag) {
            $insertTag->execute([$uid,$tag]);
            $tagId = (int)$pdo->query("SELECT tag_id FROM tags WHERE user_id={$uid} AND name=" . $pdo->quote($tag))->fetchColumn();
            $tx = $pdo->query("SELECT transaction_id FROM transactions WHERE user_id={$uid} ORDER BY RAND() LIMIT 1")->fetchColumn();
            $insertTagMap->execute([$tx,$tagId]);
        }
    }

    $insertLabel = $pdo->prepare(
        'INSERT INTO training_labels(user_id,description,category_id,source,is_active)
         SELECT ?,?,?,?,TRUE
         WHERE NOT EXISTS (SELECT 1 FROM training_labels WHERE COALESCE(user_id,0)=COALESCE(?,0) AND description=? AND category_id=?)'
    );
    $adminLabels = [
        ['Lương tháng công ty', 'Lương'],
        ['Nhận lương chuyển khoản', 'Lương'],
        ['Thưởng dự án quý', 'Thưởng'],
        ['Thanh toán dự án freelance', 'Freelance'],
        ['Tiền thuê nhà phòng trọ', 'Nhà ở'],
        ['Hóa đơn tiền điện nước', 'Điện nước'],
        ['Cước internet wifi cáp quang', 'Internet'],
        ['Ăn trưa quán cơm phở cà phê', 'Ăn uống'],
        ['Đổ xăng xe Grab gửi xe', 'Đi lại'],
        ['Mua sắm siêu thị đồ gia dụng', 'Mua sắm'],
        ['Xem phim nghe nhạc giải trí', 'Giải trí'],
        ['Khám bệnh mua thuốc y tế', 'Y tế'],
        ['Học phí sách vở khóa học', 'Giáo dục'],
    ];
    foreach ($adminLabels as [$desc, $cat]) {
        $insertLabel->execute([null, $desc, $categoryIds[$cat], 'admin', null, $desc, $categoryIds[$cat]]);
    }
    foreach ($profiles as $email => $profile) {
        $uid = $userIds[$email];
        $insertLabel->execute([$uid,'Ăn trưa quán cơm',$categoryIds['Ăn uống'],'user',$uid,'Ăn trưa quán cơm',$categoryIds['Ăn uống']]);
        $insertLabel->execute([$uid,'Xăng xe Grab',$categoryIds['Đi lại'],'user',$uid,'Xăng xe Grab',$categoryIds['Đi lại']]);
    }

    $forecastModel = (int)$pdo->query("SELECT model_id FROM ml_models WHERE model_type='forecast' AND status='active' LIMIT 1")->fetchColumn();
    $anomalyModel = (int)$pdo->query("SELECT model_id FROM ml_models WHERE model_type='anomaly' AND status='active' LIMIT 1")->fetchColumn();
    $insertForecast = $pdo->prepare(
        'INSERT INTO expense_forecasts(user_id,model_id,forecast_month,forecast_scope,layer,category_id,item_name,predicted_amount,min_amount,max_amount,confidence,basis,expected_date)
         SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?
         WHERE NOT EXISTS (
           SELECT 1 FROM expense_forecasts
           WHERE user_id=? AND forecast_month=? AND forecast_scope=? AND layer=? AND item_name=?
         )'
    );
    $insertInvoice = $pdo->prepare(
        'INSERT INTO invoices(user_id,matched_tx_id,vendor_name,invoice_date,total_amount,ocr_confidence,similarity_score,status,file_path)
         SELECT ?,?,?,?,?,?,?,?,?
         WHERE NOT EXISTS (
           SELECT 1 FROM invoices WHERE user_id=? AND file_path=?
         )'
    );
    $insertAlert = $pdo->prepare(
        'INSERT INTO anomaly_alerts(user_id,transaction_id,model_id,score,confidence,reason,feedback)
         VALUES(?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE score=VALUES(score), confidence=VALUES(confidence)'
    );
    $invoiceUploadDir = __DIR__ . '/../uploads/invoices';
    if (!is_dir($invoiceUploadDir)) {
        mkdir($invoiceUploadDir, 0750, true);
    }
    // 1x1 JPEG tối giản hợp lệ để tài khoản demo bấm "Xem" hóa đơn mẫu không bị lỗi 404
    $sampleJpeg = base64_decode(
        '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////'
        . 'wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='
    );
    foreach (['demo.jpg', 'duplicate.jpg', 'error.jpg'] as $sampleFile) {
        $samplePath = $invoiceUploadDir . '/' . $sampleFile;
        if (!is_file($samplePath) && $sampleJpeg !== false) {
            file_put_contents($samplePath, $sampleJpeg);
        }
    }

    $markTxMatched = $pdo->prepare("UPDATE transactions SET reconcile_status='Matched' WHERE transaction_id=? AND user_id=?");
    foreach ($profiles as $email => $profile) {
        $uid = $userIds[$email];
        $monthText = $now->format('Y-m');
        $insertForecast->execute([$uid,$forecastModel,$monthText,'next_month','fixed',$categoryIds['Nhà ở'],'Tiền nhà', $profile['rent'],$profile['rent']*0.95,$profile['rent']*1.05,0.95,'Lịch định kỳ',$now->modify('+5 days')->format('Y-m-d'), $uid,$monthText,'next_month','fixed','Tiền nhà']);
        $insertForecast->execute([$uid,$forecastModel,$monthText,'next_month','variable',$categoryIds['Ăn uống'],'Ăn uống', $profile['food'],$profile['food']*0.8,$profile['food']*1.2,0.72,'Xu hướng 6 tháng',null, $uid,$monthText,'next_month','variable','Ăn uống']);
        $insertForecast->execute([$uid,$forecastModel,$monthText,'next_month','seasonal',$categoryIds['Mua sắm'],'Mua sắm mùa vụ', 1500000,1200000,1800000,0.45,'So sánh cùng kỳ năm trước',null, $uid,$monthText,'next_month','seasonal','Mua sắm mùa vụ']);

        $matchedTx = (int)$pdo->query("SELECT transaction_id FROM transactions WHERE user_id={$uid} AND description='Chi mua sắm bất thường' LIMIT 1")->fetchColumn();
        $insertInvoice->execute([$uid,$matchedTx ?: null,'Siêu thị VN',$now->modify('-2 days')->format('Y-m-d'),9000000,0.92,0.88,$matchedTx ? 'Matched' : 'Unmatched','uploads/invoices/demo.jpg', $uid,'uploads/invoices/demo.jpg']);
        if ($matchedTx) {
            $markTxMatched->execute([$matchedTx, $uid]);
        }
        $insertInvoice->execute([$uid,null,'Siêu thị VN',$now->modify('-2 days')->format('Y-m-d'),9000000,0.70,0.50,'Unmatched','uploads/invoices/duplicate.jpg', $uid,'uploads/invoices/duplicate.jpg']);
        $insertInvoice->execute([$uid,null,'Hóa đơn lỗi thử nghiệm',$now->modify('-1 day')->format('Y-m-d'),0,0.21,0.10,'Unmatched','uploads/invoices/error.jpg', $uid,'uploads/invoices/error.jpg']);

        if ($matchedTx) {
            $insertAlert->execute([$uid,$matchedTx,$anomalyModel,4.2,0.84,'Số tiền cao bất thường trong danh mục Mua sắm','pending']);
        }
    }

    $insertError = $pdo->prepare(
        "INSERT INTO system_error_logs(user_id,severity,source,message,context)
         SELECT ?,?,?,?,?
         WHERE NOT EXISTS (
           SELECT 1 FROM system_error_logs WHERE user_id=? AND source=? AND message=?
         )"
    );
    foreach ($profiles as $email => $profile) {
        $uid = $userIds[$email];
        $insertError->execute([$uid,'warning','import_csv','Bỏ qua dòng thiếu mô tả',json_encode(['line'=>3]), $uid,'import_csv','Bỏ qua dòng thiếu mô tả']);
    }

    $insertAudit = $pdo->prepare(
        "INSERT INTO audit_logs(user_id,action,entity_type,entity_id,details,ip_address)
         SELECT ?,?,?,?,?,?
         WHERE NOT EXISTS (
           SELECT 1 FROM audit_logs WHERE user_id=? AND action='seed' AND entity_type='system' AND entity_id='demo'
         )"
    );
    foreach ($userIds as $email => $uid) {
        $insertAudit->execute([$uid,'seed','system','demo',json_encode(['email'=>$email],JSON_UNESCAPED_UNICODE),'127.0.0.1', $uid]);
    }

    $pdo->commit();
    echo "Seed hoàn tất: " . count($userIds) . " tài khoản, {$txCount} giao dịch.\n";
} catch (Throwable $exception) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    fwrite(STDERR, "Seed lỗi: {$exception->getMessage()}\n");
    exit(1);
}
